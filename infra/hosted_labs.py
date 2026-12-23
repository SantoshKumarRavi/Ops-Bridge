"""Run fixed examples only. Never expose arbitrary adapter writes or service credentials."""
import asyncio
import json
import os
import secrets
import socket
import tempfile
import subprocess
import time
import uuid
from contextlib import closing
from pathlib import Path

import boto3
import nats
from botocore.config import Config
from pymongo import MongoClient
import pika
import pymysql
import redis
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials

import adapters
from cqrs import CommandStore, ProjectionWorker
from saga import OnboardingSaga

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
password = os.environ["PORTFOLIO_PASSWORD"].encode()
if len(password) < 16:
    raise RuntimeError("Demo password required")
lock = asyncio.Lock()


def authorize(request: Request, credentials: HTTPBasicCredentials = Depends(HTTPBasic())):
    if credentials.username != "demo" or not secrets.compare_digest(credentials.password.encode(), password):
        raise HTTPException(401, headers={"WWW-Authenticate": "Basic"})
    if request.method == "POST" and request.headers.get("origin") != "https://" + os.environ["RENDER_EXTERNAL_HOSTNAME"]:
        raise HTTPException(403)


@app.get("/health")
def health():
    for port in (5672, 6379, 4222):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                pass
        except OSError:
            raise HTTPException(503, "Starting brokers")
    return {"status": "ok", "service": "integration-lab"}


@app.get("/", dependencies=[Depends(authorize)], response_class=HTMLResponse)
def index():
    return """<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>OpsBridge labs</title>
    <style>body{margin:8vh auto;padding:0 6%;max-width:650px;background:#f3f7fa;color:#152e44;font:17px/1.6 system-ui}
    button{font:inherit;border:0;border-radius:.6rem;padding:.6em 1em;background:#086865;color:white;cursor:pointer}</style>
    <h1>OpsBridge architecture labs</h1><p>Each example opens a JSON result. Use Back to run another.
    All records are fictional and temporary.</p>
    <form action="/saga" method="post"><button>Run Saga recovery</button>
    <p>Fail a welcome step, interrupt compensation, then resume from SQLite.</p></form>
    <form action="/cqrs" method="post"><button>Run CQRS projection</button>
    <p>Compare the stale read with the updated read and a full rebuild.</p></form>
    <form action="/messaging" method="post"><button>Run broker round trip</button>
    <p>Match one synthetic ID across Redis, RabbitMQ and NATS.</p></form>
    <form action="/documents" method="post"><button>Run document database round trip</button>
    <p>Verify the same synthetic record in managed MongoDB and DynamoDB Local running on the hosted lab.</p></form>
    <form action="/mysql" method="post"><button>Run MySQL upsert and readback</button>
    <p>Start the actual MySQL 8.4 engine for one synthetic record, update it, confirm the result, then stop it.</p></form></html>"""


@app.post("/saga", dependencies=[Depends(authorize)])
def saga():
    with tempfile.TemporaryDirectory() as folder:
        db = Path(folder) / "saga.sqlite"
        with closing(OnboardingSaga(db)) as worker:
            key = worker.create(str(uuid.uuid4()), "synthetic-worker")
            first = worker.run(key, fail_at="send_welcome", fail_compensation_at="provision_access")
        with closing(OnboardingSaga(db)) as resumed:
            return {"initial": first, "recovered": resumed.run(key)}


@app.post("/cqrs", dependencies=[Depends(authorize)])
def cqrs():
    with tempfile.TemporaryDirectory() as folder:
        db = Path(folder) / "commands.sqlite"
        with closing(CommandStore(db)) as commands, closing(ProjectionWorker(db, Path(folder) / "read.sqlite")) as view:
            commands.open_case("portfolio", "case-1", "synthetic", "open")
            view.project_pending()
            commands.transition_case("portfolio", "case-1", "IN_REVIEW", 1, "transition")
            stale = view.get_case("portfolio", "case-1")
            view.project_pending()
            current = view.get_case("portfolio", "case-1")
            view.rebuild()
            return {"stale": stale, "current": current, "rebuilt": view.get_case("portfolio", "case-1")}


def roundtrip(record):
    adapters.redis_upsert(record, "portfolio")
    with redis.Redis.from_url(os.environ["REDIS_URL"]) as client:
        key = "opsbridge:portfolio:record:" + record.key
        stored = json.loads(client.getdel(key))
    adapters.rabbit_publish(record, "portfolio")
    with closing(pika.BlockingConnection(pika.URLParameters(os.environ["RABBITMQ_URL"]))) as connection:
        channel = connection.channel()
        for _ in range(10):
            _, _, body = channel.basic_get("opsbridge.lab", auto_ack=True)
            if body and json.loads(body)["key"] == record.key:
                return stored["id"], json.loads(body)["data"]["id"]
    raise HTTPException(503, "RabbitMQ delivery missing")


@app.post("/messaging", dependencies=[Depends(authorize)])
async def messaging():
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        key = str(uuid.uuid4())
        record = adapters.Record(key=key, data={"id": key})
        cache, queue = await asyncio.to_thread(roundtrip, record)
        client = await nats.connect(os.environ["NATS_URL"], max_reconnect_attempts=1)
        try:
            sub = await client.subscribe("opsbridge.lab.v1")
            await client.flush(timeout=3)
            await adapters.nats_publish(record, "portfolio")
            subject = json.loads((await sub.next_msg(timeout=3)).data)["data"]["id"]
        finally:
            await client.close()
        if not key == cache == queue == subject:
            raise HTTPException(503, "Round trip mismatch")
        return {"id": key, "redis": cache, "rabbitmq": queue, "nats": subject}


def document_roundtrip():
    # Only the fixed fixture is written. The managed collection is isolated from studies.
    if not os.environ.get("MONGODB_URL"):
        raise HTTPException(503, "Managed MongoDB connection missing")
    key = str(uuid.uuid4())
    record = adapters.Record(key=key, data={"id": key, "kind": "synthetic-documents"})
    identifier = "portfolio:" + key
    with MongoClient(os.environ["MONGODB_URL"], serverSelectionTimeoutMS=8000) as mongo:
        collection = mongo[os.environ["MONGODB_DATABASE"]][os.environ["MONGODB_COLLECTION"]]
        try:
            adapters.mongo_upsert(record, "portfolio")
            saved = collection.find_one({"_id": identifier})
            if saved is None or saved["data"] != record.data:
                raise HTTPException(503, "Managed MongoDB record mismatch")
        finally:
            collection.delete_one({"_id": identifier})

    # Only start the JVM during the exercise to keep the free instance within its memory quota.
    endpoint = os.environ["DYNAMODB_ENDPOINT"]
    process = subprocess.Popen([
        "java", "-Xms24m", "-Xmx96m", "-XX:+UseSerialGC",
        "-XX:ActiveProcessorCount=1", "-Djava.library.path=/opt/dynamodb/DynamoDBLocal_lib",
        "-jar", "/opt/dynamodb/DynamoDBLocal.jar", "-inMemory", "-sharedDb", "-port", "8000",
    ], cwd="/tmp")
    try:
        client = boto3.client(
            "dynamodb", endpoint_url=endpoint, region_name=os.environ["AWS_REGION"],
            aws_access_key_id="local", aws_secret_access_key="local",
            config=Config(connect_timeout=2, read_timeout=3, retries={"max_attempts": 0}),
        )
        deadline = time.monotonic() + 65
        while True:
            try:
                client.list_tables()
                break
            except Exception:
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise HTTPException(503, "DynamoDB Local did not start")
                time.sleep(1)
        adapters.dynamodb_upsert(record, "portfolio")
        item = client.get_item(
            TableName=os.getenv("DYNAMODB_TABLE", "opsbridge-records"),
            Key={"pk": {"S": identifier}}, ConsistentRead=True,
        ).get("Item")
        if not item or json.loads(item["data"]["S"]) != record.data:
            raise HTTPException(503, "DynamoDB record mismatch")
        return {"id": key, "mongodb": saved["data"]["id"], "dynamodb": json.loads(item["data"]["S"])["id"], "dynamodbMode": "hosted-emulator"}
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


@app.post("/documents", dependencies=[Depends(authorize)])
async def documents():
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        return await asyncio.to_thread(document_roundtrip)


def mysql_roundtrip():
    key = str(uuid.uuid4())
    secret = secrets.token_hex(24)
    root_secret = secrets.token_hex(24)
    record = adapters.Record(key=key, data={"id": key, "version": 1})
    with tempfile.TemporaryDirectory(prefix="mysql-") as folder:
        data = Path(folder) / "data"
        init = Path(folder) / "init.sql"
        init.write_text(
            "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + root_secret + "';\n"
            "CREATE DATABASE opsbridge;\n"
            "CREATE USER 'opsbridge'@'127.0.0.1' IDENTIFIED BY '" + secret + "';\n"
            "GRANT SELECT,INSERT,UPDATE,CREATE ON opsbridge.* TO 'opsbridge'@'127.0.0.1';\n"
        )
        init.chmod(0o600)
        env = {**os.environ, "LD_LIBRARY_PATH": "/opt/mysql/lib"}
        base = [
            "/opt/mysql/bin/mysqld", "--no-defaults", "--basedir=/opt/mysql",
            "--datadir=" + str(data), "--lc-messages-dir=/opt/mysql/share",
            "--plugin-dir=/opt/mysql/plugin", "--performance-schema=OFF",
            "--innodb-buffer-pool-size=32M", "--innodb-redo-log-capacity=8388608",
            "--max-connections=10", "--table-open-cache=64", "--mysqlx=OFF", "--skip-name-resolve",
            "--innodb-flush-method=fsync", "--skip-log-bin",
        ]
        # The data directory and bootstrap credentials belong only to this exercise.
        initialized = subprocess.run(
            [*base, "--initialize-insecure"], env=env, cwd=folder,
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=75,
        )
        if initialized.returncode:
            # The initializer failure happens before any credential is passed to the engine.
            print(initialized.stderr.decode(errors="replace")[-1400:], flush=True)
            raise HTTPException(503, "MySQL initialization failed")
        process = subprocess.Popen([
            *base, "--bind-address=127.0.0.1", "--port=3306",
            "--socket=" + str(Path(folder) / "mysql.sock"),
            "--pid-file=" + str(Path(folder) / "mysql.pid"),
            "--init-file=" + str(init),
        ], env=env, cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        old_url = os.environ.get("MYSQL_URL")
        try:
            deadline = time.monotonic() + 55
            while True:
                try:
                    with pymysql.connect(host="127.0.0.1", port=3306, user="opsbridge",
                                         password=secret, database="opsbridge", connect_timeout=2) as check:
                        with check.cursor() as cursor:
                            cursor.execute("SELECT VERSION()")
                            version = cursor.fetchone()[0]
                    break
                except pymysql.MySQLError:
                    if process.poll() is not None or time.monotonic() >= deadline:
                        raise HTTPException(503, "MySQL did not start")
                    time.sleep(1)
            os.environ["MYSQL_URL"] = "mysql+pymysql://opsbridge:" + secret + "@127.0.0.1:3306/opsbridge"
            adapters.mysql_upsert(record, "portfolio")
            record.data["version"] = 2
            adapters.mysql_upsert(record, "portfolio")
            with pymysql.connect(host="127.0.0.1", user="opsbridge", password=secret,
                                 database="opsbridge", connect_timeout=3) as connection:
                with connection.cursor() as cursor:
                    cursor.execute("SELECT payload FROM integration_records WHERE tenant_id=%s AND record_key=%s",
                                   ("portfolio", key))
                    rows = cursor.fetchall()
            if len(rows) != 1 or json.loads(rows[0][0]) != record.data:
                raise HTTPException(503, "MySQL upsert readback mismatch")
            return {"id": key, "mysql": json.loads(rows[0][0]), "engineVersion": version}
        finally:
            if old_url is None:
                os.environ.pop("MYSQL_URL", None)
            else:
                os.environ["MYSQL_URL"] = old_url
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


@app.post("/mysql", dependencies=[Depends(authorize)])
async def mysql():
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        return await asyncio.to_thread(mysql_roundtrip)

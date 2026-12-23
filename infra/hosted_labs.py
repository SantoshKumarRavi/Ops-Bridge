"""Run fixed examples only. Never expose arbitrary adapter writes or service credentials."""
import asyncio
import json
import os
import secrets
import socket
import tempfile
import subprocess
import shutil
import time
import uuid
import re
from elasticsearch import Elasticsearch
from contextlib import closing
from pathlib import Path

import boto3
import nats
from botocore.config import Config
from pymongo import MongoClient
from neo4j import GraphDatabase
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

# Render mounts only this service's secret file. Do not log its values.
graph_config_path = Path("/etc/secrets/opsbridge-neo4j.env")
if graph_config_path.is_file():
    for line in graph_config_path.read_text(encoding="utf-8-sig").splitlines():
        name, separator, value = line.partition("=")
        if separator and name.strip() in {"NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD", "NEO4J_DATABASE"}:
            os.environ[name.strip()] = value.strip().strip('"').strip("'")
    if "NEO4J_USERNAME" in os.environ:
        os.environ["NEO4J_USER"] = os.environ["NEO4J_USERNAME"]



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
    <p>Start the actual MySQL 8.4 engine for one synthetic record, update it, confirm the result, then stop it.</p></form>
    <form action="/graph" method="post"><button>Run Neo4j graph round trip</button>
    <p>Create a synthetic case and evidence relationship in the managed graph, query its path, then remove the fixture.</p></form>
    <form action="/memgraph" method="post"><button>Run Memgraph relationship query</button>
    <p>Start a temporary Memgraph engine and confirm a directed evidence relationship over Bolt.</p></form>
    <form action="/search" method="post"><button>Run Elasticsearch index and search</button>
    <p>Start the search engine and verify a full-text search against a synthetic document.</p></form></html>"""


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
            "--innodb-buffer-pool-size=32M", "--innodb-redo-log-capacity=64M",
            "--max-connections=10", "--table-open-cache=64", "--mysqlx=OFF", "--skip-name-resolve",
            "--innodb-flush-method=fsync", "--skip-log-bin", "--secure-file-priv=NULL",
        ]
        # Copy a fresh, empty, build-initialized database for each exercise.
        shutil.copytree("/opt/mysql-template", data)
        errlog = Path(folder) / "mysql.err"
        process = subprocess.Popen([
            *base, "--log-error=" + str(errlog), "--bind-address=127.0.0.1", "--port=3306",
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
                        codes = sorted(set(__import__("re").findall(r"\[MY-[0-9]+\]", errlog.read_text(errors="replace") if errlog.exists() else "")))
                        print("MySQL startup stopped; diagnostics:", codes, "exit", process.poll(), flush=True)
                        raise HTTPException(503, "MySQL did not start: " + ",".join(codes))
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


def graph_roundtrip():
    uri = os.environ.get("NEO4J_URI", "")
    user = os.environ.get("NEO4J_USER", "")
    credential = os.environ.get("NEO4J_PASSWORD", "")
    database = os.environ.get("NEO4J_DATABASE", "neo4j")
    if not uri.startswith("neo4j+s://") or not user or not credential:
        raise HTTPException(503, "Managed Neo4j connection missing")
    key = str(uuid.uuid4())
    record = adapters.Record(key=key, data={"id": key, "kind": "synthetic-graph"})
    evidence_key = key + ":evidence"
    with GraphDatabase.driver(uri, auth=(user, credential), connection_timeout=12,
                              connection_acquisition_timeout=15, max_transaction_retry_time=5) as driver:
        try:
            adapters.graph_upsert("neo4j", record, "portfolio")
            driver.execute_query(
                "MATCH (r:OpsRecord {tenantId:$tenant,key:$key}) "
                "MERGE (e:OpsEvidence {tenantId:$tenant,key:$evidence}) "
                "MERGE (r)-[:HAS_EVIDENCE]->(e)",
                tenant="portfolio", key=key, evidence=evidence_key, database_=database,
            )
            rows, _, _ = driver.execute_query(
                "MATCH (r:OpsRecord {tenantId:$tenant,key:$key})-[rel:HAS_EVIDENCE]->"
                "(e:OpsEvidence {tenantId:$tenant,key:$evidence}) "
                "RETURN r.payload AS payload, type(rel) AS relationship, e.key AS evidence",
                tenant="portfolio", key=key, evidence=evidence_key, database_=database,
            )
            if len(rows) != 1 or json.loads(rows[0]["payload"]) != record.data:
                raise HTTPException(503, "Neo4j relationship readback mismatch")
            return {"id": key, "neo4j": json.loads(rows[0]["payload"])["id"],
                    "relationship": rows[0]["relationship"], "evidence": rows[0]["evidence"],
                    "mode": "managed-aura"}
        except HTTPException:
            raise
        except Exception as error:
            print("Neo4j round trip failed:", type(error).__name__, flush=True)
            raise HTTPException(503, "Neo4j round trip unavailable") from None
        finally:
            # Only remove the unique, synthetic nodes created by this exercise.
            try:
                driver.execute_query(
                    "MATCH (n {tenantId:$tenant}) WHERE (n:OpsRecord AND n.key=$key) "
                    "OR (n:OpsEvidence AND n.key=$evidence) DETACH DELETE n",
                    tenant="portfolio", key=key, evidence=evidence_key, database_=database,
                )
            except Exception as error:
                print("Neo4j fixture cleanup failed:", type(error).__name__, flush=True)


@app.post("/graph", dependencies=[Depends(authorize)])
async def graph():
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        return await asyncio.to_thread(graph_roundtrip)


def stop_engine(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def memgraph_roundtrip():
    key = str(uuid.uuid4())
    record = adapters.Record(key=key, data={"id": key, "kind": "synthetic-memgraph"})
    uri = "bolt://127.0.0.1:7688"
    with tempfile.TemporaryDirectory(prefix="memgraph-") as folder:
        modules = Path(folder) / "modules"
        modules.mkdir()
        process = subprocess.Popen([
            "/opt/memgraph/bin/memgraph", "--data-directory=" + folder,
            "--bolt-address=127.0.0.1", "--bolt-port=7688", "--bolt-num-workers=2",
            "--memory-limit=128", "--storage-mode=IN_MEMORY_TRANSACTIONAL",
            "--storage-snapshot-interval-sec=0", "--storage-snapshot-on-exit=false",
            "--storage-wal-enabled=false", "--telemetry-enabled=false",
            "--allow-load-csv=false", "--query-modules-directory=" + str(modules),
            "--log-file=", "--also-log-to-stderr=true",
        ], cwd=folder, env={**os.environ, "LD_LIBRARY_PATH": "/opt/memgraph/lib"})
        try:
            with GraphDatabase.driver(uri, auth=None, connection_timeout=3, connection_acquisition_timeout=3,
                                      max_transaction_retry_time=0) as driver:
                deadline = time.monotonic() + 50
                while True:
                    try:
                        driver.verify_connectivity()
                        break
                    except Exception:
                        if process.poll() is not None or time.monotonic() >= deadline:
                            raise HTTPException(503, "Memgraph did not start")
                        time.sleep(1)
                adapters.graph_upsert("memgraph", record, "portfolio")
                with driver.session() as session:
                    row = session.run(
                        "MATCH (r:OpsRecord {tenantId:$tenant,key:$key}) "
                        "CREATE (r)-[rel:HAS_EVIDENCE]->(e:OpsEvidence {key:$evidence}) "
                        "RETURN r.payload AS payload, type(rel) AS relationship, e.key AS evidence",
                        tenant="portfolio", key=key, evidence=key+":evidence",
                    ).single(strict=True)
                    if json.loads(row["payload"]) != record.data:
                        raise HTTPException(503, "Memgraph readback mismatch")
                    return {"id": key, "memgraph": json.loads(row["payload"])["id"],
                            "relationship": row["relationship"], "evidence": row["evidence"]}
        finally:
            stop_engine(process)


@app.post("/memgraph", dependencies=[Depends(authorize)])
async def memgraph():
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        return await asyncio.to_thread(memgraph_roundtrip)


def search_roundtrip():
    key = str(uuid.uuid4())
    record = adapters.Record(key=key, data={"id": key, "text": "Synthetic work eligibility evidence"})
    with tempfile.TemporaryDirectory(prefix="search-") as folder:
        conf = Path(folder) / "config"
        shutil.copytree("/opt/elasticsearch/config", conf)
        (conf / "elasticsearch.yml").write_text(
            "cluster.name: opsbridge-synthetic\n"
            "node.name: demo-search\n"
            "network.host: 127.0.0.1\n"
            "http.port: 9200\n"
            "discovery.type: single-node\n"
            "xpack.security.enabled: false\n"
            "xpack.ml.enabled: false\n"
            "ingest.geoip.downloader.enabled: false\n"
            "node.store.allow_mmap: false\n"
            "path.data: " + folder + "/data\n"
            "path.logs: " + folder + "/logs\n"
        )
        (Path(folder) / "logs").mkdir()
        process = subprocess.Popen([
            "/opt/elasticsearch/bin/elasticsearch",
        ], cwd=folder, env={**os.environ, "ES_PATH_CONF": str(conf),
                           "ES_JAVA_OPTS": "-Xms128m -Xmx128m -XX:ActiveProcessorCount=1 -XX:MaxDirectMemorySize=32m"})
        try:
            with Elasticsearch("http://127.0.0.1:9200", request_timeout=5, max_retries=0) as search:
                deadline = time.monotonic() + 100
                while True:
                    try:
                        info = search.info()
                        break
                    except Exception:
                        if process.poll() is not None or time.monotonic() >= deadline:
                            raise HTTPException(503, "Elasticsearch did not start")
                        time.sleep(2)
                adapters.elastic_upsert(record, "portfolio")
                search.indices.refresh(index="opsbridge-records")
                result = search.search(index="opsbridge-records", query={
                    "bool": {"filter": [{"term": {"tenantId.keyword": "portfolio"}}],
                             "must": [{"match": {"data.text": "eligibility evidence"}}]}
                })
                hits = result["hits"]["hits"]
                if len(hits) != 1 or hits[0]["_source"]["data"]["id"] != key:
                    raise HTTPException(503, "Elasticsearch search readback mismatch")
                return {"id": key, "elasticsearch": hits[0]["_source"]["data"]["id"],
                        "version": info["version"]["number"], "hits": len(hits)}
        finally:
            stop_engine(process)


# Search JVM startup can take longer than the public HTTP request deadline.
search_jobs = {}


@app.post("/search", dependencies=[Depends(authorize)])
async def start_search(request: Request):
    if lock.locked():
        raise HTTPException(429)
    job_id = str(uuid.uuid4())
    search_jobs.clear()
    search_jobs[job_id] = {"status": "running"}
    await lock.acquire()

    async def run():
        try:
            result = await asyncio.to_thread(search_roundtrip)
            search_jobs[job_id] = {"status": "complete", "result": result}
        except HTTPException as error:
            search_jobs[job_id] = {"status": "failed", "detail": error.detail}
        except Exception as error:
            print("Elasticsearch exercise failed:", type(error).__name__, flush=True)
            search_jobs[job_id] = {"status": "failed", "detail": "Elasticsearch exercise unavailable"}
        finally:
            lock.release()

    asyncio.create_task(run())
    if "application/json" in request.headers.get("Accept", ""):
        return {"jobId": job_id, "status": "running"}
    return HTMLResponse(
        '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3;url=/search/' +
        job_id + '"><title>Search exercise</title><p>Starting Elasticsearch. The result will open when ready.</p>'
        '<a href="/search/' + job_id + '">Check now</a>', status_code=202,
    )


@app.get("/search/{job_id}", dependencies=[Depends(authorize)])
def search_status(job_id: str, request: Request):
    if not re.fullmatch(r"[0-9a-f-]{36}", job_id) or job_id not in search_jobs:
        raise HTTPException(404, "Exercise not found")
    result = search_jobs[job_id]
    if result["status"] == "running" and "application/json" not in request.headers.get("Accept", ""):
        return HTMLResponse('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3">'
                            '<title>Search exercise</title><p>Elasticsearch is starting. This page refreshes automatically.</p>')
    return result

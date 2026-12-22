"""Run fixed examples only. Never expose arbitrary adapter writes or service credentials."""
import asyncio
import json
import os
import secrets
import socket
import tempfile
import uuid
from contextlib import closing
from pathlib import Path

import nats
import pika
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
    <p>Match one synthetic ID across Redis, RabbitMQ and NATS.</p></form></html>"""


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

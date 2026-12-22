"""Authenticated fixed exercises with a private deterministic completion endpoint."""
import asyncio
import json
import os
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials

from app import ReviewInput, autogen_review, semantic_kernel_review

site = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
lock = asyncio.Lock()
password = os.environ["PORTFOLIO_PASSWORD"]
if len(password) < 16:
    raise RuntimeError("Demo login required")


class Fixture(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/v1/chat/completions":
            return self.send_error(404)
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        message = "Simulated analyst. A document is missing. Its contents and validity are unknown."
        if "Analyst notes:" in str(payload["messages"]):
            message = "Simulated reviewer. Ask a human to inspect the missing document before proceeding."
        elif "Summarize this synthetic" in str(payload["messages"]):
            message = "Simulated summary. Missing evidence requires a human review against policy."
        response = json.dumps({
            "id": "chatcmpl-fixture", "created": int(time.time()), "object": "chat.completion",
            "model": payload["model"],
            "choices": [{"index": 0, "message": {"role": "assistant", "content": message}, "finish_reason": "stop"}],
            "usage": {"completion_tokens": 0, "prompt_tokens": 0, "total_tokens": 0},
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)


def auth(request: Request, creds: HTTPBasicCredentials = Depends(HTTPBasic())):
    if creds.username != "demo" or not secrets.compare_digest(creds.password.encode(), password.encode()):
        raise HTTPException(401, headers={"WWW-Authenticate": "Basic"})
    if request.method == "POST" and request.headers.get("origin") != "https://" + os.environ["RENDER_EXTERNAL_HOSTNAME"]:
        raise HTTPException(403)


@site.get("/health")
def health():
    return {"service": "agent-framework-lab", "model": "simulated", "status": "ok"}


@site.get("/", dependencies=[Depends(auth)], response_class=HTMLResponse)
def home():
    return """<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>OpsBridge agents</title>
    <style>body{margin:9vh auto;padding:0 6%;max-width:650px;background:#f3f7fa;color:#152e44;font:17px/1.6 system-ui}
    button{font:inherit;border:0;border-radius:.6rem;padding:.6em 1em;background:#086865;color:white;cursor:pointer}</style>
    <h1>Agent framework lab</h1><p>Run a framework with a fixed synthetic scenario and simulated model replies. No external model, messages or decisions. Each button opens JSON. Use Back to compare results.</p>
    <form method="post" action="/autogen"><button>AutoGen</button> Analyst and reviewer</form><br>
    <form method="post" action="/kernel"><button>Semantic Kernel</button> Human review summary</form><br>
    <form method="post" action="/mcp"><button>MCP</button> Read a hosted case and build an outline over stdio</form></html>"""


async def mcp_demo():
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    params = StdioServerParameters(command=sys.executable, args=["/app/server.py"], env={
        "API_GATEWAY_URL": "https://opsbridge-intake.onrender.com/api/v1",
        "OPSBRIDGE_MCP_TENANT_ID": "portfolio", "PORTFOLIO_PASSWORD": password,
    })
    async with stdio_client(params) as (reader, writer):
        async with ClientSession(reader, writer) as client:
            await client.initialize()

            async def call(name, args):
                result = await client.call_tool(name, args)
                if result.isError:
                    raise RuntimeError("MCP tool failed")
                return result.structuredContent or json.loads(result.content[0].text)

            cases = await call("list_onboarding_cases", {"limit": 1})
            case = None
            if cases["items"]:
                case_id = cases["items"][0]["id"]
                detail = await call("get_onboarding_case", {"case_id": case_id})
                if case_id != detail["id"]:
                    raise RuntimeError("Case ID mismatch")
                case = {"id": case_id, "status": detail["status"], "auditCount": len(detail["audit_events"])}
            outline = await call("outline_onboarding_automation", {"description": "Review missing synthetic evidence."})
            return {"transport": "stdio", "case": case, "outline": outline}


@site.post("/{exercise}", dependencies=[Depends(auth)])
async def demo(exercise: str):
    if lock.locked():
        raise HTTPException(429)
    async with lock:
        sample = ReviewInput(scenario="A synthetic onboarding case has a missing document.")
        if exercise == "autogen":
            return await autogen_review(sample)
        if exercise == "kernel":
            return await semantic_kernel_review(sample)
        if exercise == "mcp":
            return await mcp_demo()
        raise HTTPException(404)


if __name__ == "__main__":
    fixture = ThreadingHTTPServer(("127.0.0.1", 8181), Fixture)
    threading.Thread(target=fixture.serve_forever, daemon=True).start()
    uvicorn.run(site, host="0.0.0.0", port=int(os.environ["PORT"]), access_log=False)

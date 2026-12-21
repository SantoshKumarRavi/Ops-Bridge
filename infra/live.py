"""Serve the read-only GraphQL router and ticket-authenticated WebSockets."""
import base64
import hmac
import os

from fastapi import Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from realtime import app
from queries import graphql_router

password = os.environ["PORTFOLIO_PASSWORD"]
if len(password) < 16 or len(os.environ.get("REALTIME_TICKET_SECRET", "")) < 32:
    raise RuntimeError("Missing live service credentials")
expected = b"Basic " + base64.b64encode(("demo:" + password).encode())


@app.middleware("http")
async def protect(request: Request, call_next):
    if request.url.path == "/health":
        await app.state.redis.ping()
        return await call_next(request)
    if request.url.path != "/graphql":
        return JSONResponse({"detail": "Unavailable"}, 404)
    supplied = request.headers.get("authorization", "").encode()
    if not hmac.compare_digest(expected, supplied):
        return JSONResponse({"detail": "Login required"}, 401, headers={"WWW-Authenticate": 'Basic realm="OpsBridge queries"'})
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if not size.isascii() or not size.isdigit() or len(size) > 5 or int(size) > 12000:
            return JSONResponse({"detail": "Bounded request required"}, 413)
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "JSON required"}, 415)
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    return response


app.add_middleware(CORSMiddleware, allow_origins=[os.environ["ALLOWED_ORIGINS"]], allow_methods=["GET"])
app.include_router(graphql_router, prefix="/graphql")

# Never let an unauthenticated WebSocket bypass the HTTP-only query interface.
async def public_app(scope, receive, send):
    if scope["type"] == "websocket" and scope["path"] != "/ws/cases":
        await send({"type": "websocket.close", "code": 4403})
        return
    await app(scope, receive, send)

"""Hosted entry point for the password-protected synthetic workflow workspace."""
import base64
import hmac
import os
import re
from contextlib import asynccontextmanager

from starlette.applications import Starlette
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles

from .main import DEFAULT_OPENROUTER_MODEL, app as runtime, configured_provider

UUID = "[0-9a-fA-F-]{36}"
WORKFLOW_ROUTES = {
    "GET": re.compile(rf"/workflows(?:/nodes|/{UUID}(?:/runs/{UUID})?)?$"),
    "POST": re.compile(rf"/(?:workflows(?:/{UUID}/runs(?:/{UUID}/(?:events|approve))?)?|ai/knowledge/policies)$"),
    "PUT": re.compile(rf"/workflows/{UUID}$"),
}


@asynccontextmanager
async def lifespan(_):
    if len(os.environ.get("PORTFOLIO_PASSWORD", "")) < 16:
        raise RuntimeError("PORTFOLIO_PASSWORD must contain at least 16 characters.")
    if not os.environ.get("DATABASE_URL") or not os.environ.get("INTERNAL_SERVICE_TOKEN"):
        raise RuntimeError("DATABASE_URL and INTERNAL_SERVICE_TOKEN are required.")
    provider = configured_provider()
    if provider not in {"mock", "openrouter"} or (
        provider == "openrouter" and not os.environ.get("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL).endswith(":free")
    ):
        raise RuntimeError("The portfolio service requires mock mode or a free OpenRouter model.")
    if os.environ.get("LLM_FALLBACK_PROVIDERS", "").strip():
        raise RuntimeError("Provider fallbacks must be disabled for the portfolio service.")
    os.environ["LLM_FALLBACK_PROVIDERS"] = ""
    if os.getenv("DB_MAINTENANCE") == "true":
        yield
        return
    async with runtime.router.lifespan_context(runtime):
        yield


site = Starlette(
    lifespan=lifespan,
    routes=[Mount("/", app=StaticFiles(directory=os.getenv("PORTFOLIO_STATIC_DIR", "/opt/portfolio"), html=True))],
)


async def app(scope, receive, send):
    if scope["type"] != "http":
        return await site(scope, receive, send)
    path, method = scope["path"], scope["method"]
    if path == "/health" and method == "GET":
        return await JSONResponse({"status": "ok", "storage": "neon" if ".neon.tech/" in os.getenv("DATABASE_URL", "") else "postgres", "maintenance": os.getenv("DB_MAINTENANCE") == "true"})(scope, receive, send)
    if os.getenv("DB_MAINTENANCE") == "true" and path.startswith("/api/"):
        return await JSONResponse({"message": "Database maintenance. Please retry shortly."}, 503,
                                  headers={"Retry-After": "180"})(scope, receive, send)

    headers = Headers(scope=scope)
    if path in {"/v1/extract", "/v1/recommend"} and method == "POST":
        # Only the hosted compliance worker may call these two internal endpoints.
        service_headers = Headers(scope=scope)
        supplied = service_headers.get("x-internal-service-token", "")
        expected_token = os.environ["INTERNAL_SERVICE_TOKEN"]
        if not supplied or not hmac.compare_digest(supplied.encode(), expected_token.encode()):
            return await JSONResponse({"detail": "Service authentication required."}, 401)(scope, receive, send)
        if service_headers.get("x-tenant-id") != "portfolio":
            return await JSONResponse({"detail": "Invalid workspace."}, 403)(scope, receive, send)
        return await runtime(scope, receive, send)

    password = os.environ["PORTFOLIO_PASSWORD"]
    expected = base64.b64encode(f"demo:{password}".encode()).decode()
    scheme, _, credentials = headers.get("authorization", "").partition(" ")
    if scheme.lower() != "basic" or not hmac.compare_digest(credentials.encode(), expected.encode()):
        response = JSONResponse({"detail": "Sign in to the portfolio workspace."}, status_code=401,
                                headers={"WWW-Authenticate": 'Basic realm="OpsBridge portfolio"', "Cache-Control": "no-store"})
        return await response(scope, receive, send)

    async def secure_send(message):
        if message["type"] == "http.response.start":
            message["headers"] = [
                *message.get("headers", []),
                (b"cache-control", b"no-store"),
                (b"x-content-type-options", b"nosniff"),
                (b"content-security-policy", b"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"),
            ]
        await send(message)

    if not path.startswith("/api/"):
        return await site(scope, receive, secure_send)
    if path == "/api/v1/overview" and method == "GET":
        import httpx
        try:
            async with httpx.AsyncClient(timeout=100, follow_redirects=False, trust_env=False) as client:
                upstream = await client.get("https://opsbridge-intake.onrender.com/api/v1/cases?limit=50",
                                            auth=("demo", password))
            upstream.raise_for_status()
            result = upstream.json()
            items = []
            for case in result["items"]:
                item = {key: case.get(key) for key in (
                    "id", "worker_name", "status", "role", "updated_at", "decision_reason"
                )}
                item["documents"] = [{"id": doc["id"]} for doc in case["documents"]]
                item["audit_events"] = [
                    {**{key: event[key] for key in ("id", "event_type", "actor_id", "created_at")},
                     "details": {key: value for key, value in (event.get("details") or {}).items()
                                 if key in ("provider", "model")}}
                    for event in case["audit_events"]
                ]
                items.append(item)
            return await JSONResponse({"items": items, "total": result["total"],
                                       "next_cursor": result.get("next_cursor")})(scope, receive, secure_send)
        except (httpx.HTTPError, KeyError, ValueError, TypeError):
            return await JSONResponse({"detail": "Case overview unavailable."}, 503)(scope, receive, secure_send)
    relative = path.removeprefix("/api/v1")
    allowed = WORKFLOW_ROUTES.get(method)
    if not path.startswith("/api/v1/") or not allowed or not allowed.fullmatch(relative):
        return await JSONResponse({"detail": "Route unavailable."}, 404)(scope, receive, secure_send)
    if method in {"POST", "PUT"}:
        length = headers.get("content-length", "")
        if headers.get("x-opsbridge-portfolio") != "workflow" or headers.get("sec-fetch-site") == "cross-site":
            return await JSONResponse({"detail": "Same-site workflow request required."}, 403)(scope, receive, secure_send)
        if not length.isascii() or not length.isdigit() or len(length) > 6 or int(length) > 96_000:
            return await JSONResponse({"detail": "Invalid request size."}, 413)(scope, receive, secure_send)
        if headers.get("content-type", "").split(";", 1)[0] != "application/json":
            return await JSONResponse({"detail": "JSON required."}, 415)(scope, receive, secure_send)

    target = "/v1" + relative.removeprefix("/ai")
    trusted = [
        (b"x-tenant-id", b"portfolio"),
        (b"x-actor-id", b"portfolio-reviewer"),
        (b"x-internal-service-token", os.environ["INTERNAL_SERVICE_TOKEN"].encode()),
    ]
    forwarded = [(key, value) for key, value in scope["headers"] if key in {b"content-type", b"content-length", b"x-provider-event-id"}]
    return await runtime({**scope, "path": target, "raw_path": target.encode(), "headers": [*forwarded, *trusted]}, receive, secure_send)

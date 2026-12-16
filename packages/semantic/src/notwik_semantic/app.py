"""HTTP layer (Starlette) of the sidecar; protocol in the spec T88: loopback, bearer token, JSON."""
from __future__ import annotations

import hmac
import threading
from typing import Callable

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .service import BadRequest, Service

VERSION = "1"


def create_app(service: Service, token: str, model_name: str, ready: Callable[[], bool] = lambda: True) -> Starlette:
    async def body(request: Request) -> dict:
        try:
            data = await request.json()
        except ValueError:
            raise BadRequest("the body must be JSON") from None
        if not isinstance(data, dict):
            raise BadRequest("the body must be a JSON object")
        return data

    def guarded(handler: Callable, needs_model: bool):
        async def run(request: Request) -> JSONResponse:
            supplied = request.headers.get("authorization", "")
            if not hmac.compare_digest(supplied, f"Bearer {token}"):
                return JSONResponse({"error": "missing or wrong token"}, status_code=401)
            if needs_model and not ready():
                return JSONResponse({"error": "the model is still loading"}, status_code=503, headers={"Retry-After": "5"})
            try:
                return JSONResponse(await run_in_threadpool(handler, await body(request)))
            except BadRequest as e:
                return JSONResponse({"error": str(e)}, status_code=400)
        return run

    async def health(_: Request) -> JSONResponse:
        stats = await run_in_threadpool(service.stats)
        return JSONResponse({"ok": True, "version": VERSION, "model": model_name, "ready": ready(), **stats})

    def list_of(data: dict, key: str) -> list:
        value = data.get(key)
        if not isinstance(value, list):
            raise BadRequest(f"'{key}' must be a list")
        return value

    routes = [
        Route("/health", health),
        Route("/v1/sync", guarded(lambda d: service.sync(list_of(d, "notes")), False), methods=["POST"]),
        Route("/v1/upsert", guarded(lambda d: service.upsert(list_of(d, "notes")), True), methods=["POST"]),
        Route("/v1/remove", guarded(lambda d: service.remove(list_of(d, "paths")), False), methods=["POST"]),
        Route("/v1/search", guarded(
            lambda d: {"hits": service.search(
                d.get("query", ""), d.get("k", 10), d.get("mode", "hybrid"),
                d.get("tags"), d.get("folder"), "or" if d.get("tag_mode") is None else d.get("tag_mode"),
            )}, True,
        ), methods=["POST"]),
    ]
    # The app's webview calls the service directly: Tauri on Linux/macOS (tauri://localhost), Windows (http://tauri.localhost) and the dev server.
    cors = Middleware(
        CORSMiddleware, allow_origins=["tauri://localhost", "http://tauri.localhost", "http://localhost:5180"],
        allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"],
    )
    return Starlette(routes=routes, middleware=[cors])


def warm_up(service: Service, flag: threading.Event) -> None:
    """Loads the embedding model in the background so that /health can report `ready`."""
    service.store.encode("warm up")
    try:
        service.store.cache_prune(90)
    except Exception:
        pass
    flag.set()

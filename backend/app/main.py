import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import engine, get_db
from app.gateway.cache import clear_all_gateway_caches
from app.gateway.http_client import close_shared_http_client
from app.gateway.router import router as gateway_router
from app.gateway.warmup import warmup_gateway
from app.management.analytics import router as analytics_router
from app.management.applications import router as applications_router
from app.management.auth import auth_rate_limiter
from app.management.auth import router as auth_router
from app.management.logs import router as logs_router
from app.management.models import router as models_router
from app.management.providers import router as providers_router
from app.management.routing import router as routing_router
from app.management.settings import router as settings_router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    configure_logging(settings.log_level)
    logger.info("Starting %s in %s mode", settings.app_name, settings.environment)
    warmup_task = asyncio.create_task(warmup_gateway())
    yield
    logger.info("Shutting down %s", settings.app_name)
    if not warmup_task.done():
        warmup_task.cancel()
        with suppress(asyncio.CancelledError):
            await warmup_task
    clear_all_gateway_caches()
    await close_shared_http_client()
    await engine.dispose()


class _AdminCacheInvalidationMiddleware:
    """Pure ASGI middleware clearing gateway caches on /api/admin/* write requests."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        method = scope.get("method", "")
        is_admin_write = path.startswith("/api/admin/") and method in (
            "POST",
            "PUT",
            "PATCH",
            "DELETE",
        )
        if not is_admin_write:
            await self.app(scope, receive, send)
            return

        clear_all_gateway_caches()
        status_code = 500

        async def _send(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message.get("status", 500))
                if status_code < 400:
                    clear_all_gateway_caches()
            await send(message)

        await self.app(scope, receive, _send)


class _SafeGZipMiddleware:
    """GZip middleware that bypasses streaming /v1/chat/completions to avoid SSE buffering."""

    def __init__(self, app: ASGIApp, minimum_size: int = 1024) -> None:
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=minimum_size)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("path", "").startswith("/v1/chat/completions"):
            await self.app(scope, receive, send)
            return
        await self.gzip(scope, receive, send)


def create_app() -> FastAPI:
    clear_all_gateway_caches()
    auth_rate_limiter.clear()
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(_AdminCacheInvalidationMiddleware)
    app.add_middleware(_SafeGZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.get("/health", tags=["health"])
    async def health_liveness() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready", tags=["health"])
    async def health_readiness(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
        try:
            await db.execute(text("SELECT 1"))
            return {"status": "ready", "database": "ok"}
        except Exception as exc:
            logger.warning("Readiness check failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database unavailable",
            ) from exc

    app.include_router(auth_router)
    app.include_router(providers_router)
    app.include_router(applications_router)
    app.include_router(models_router)
    app.include_router(routing_router)
    app.include_router(analytics_router)
    app.include_router(logs_router)
    app.include_router(settings_router)
    app.include_router(gateway_router)
    return app


app = create_app()

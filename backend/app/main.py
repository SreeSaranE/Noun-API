import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import engine, get_db
from app.gateway.cache import clear_all_gateway_caches
from app.gateway.http_client import close_shared_http_client
from app.gateway.router import router as gateway_router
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
    yield
    logger.info("Shutting down %s", settings.app_name)
    clear_all_gateway_caches()
    await close_shared_http_client()
    await engine.dispose()


def create_app() -> FastAPI:
    clear_all_gateway_caches()
    auth_rate_limiter.clear()
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def invalidate_cache_on_admin_write(request: Request, call_next):
        is_admin_write = (
            request.url.path.startswith("/api/admin/")
            and request.method in ("POST", "PUT", "PATCH", "DELETE")
        )
        if is_admin_write:
            clear_all_gateway_caches()
        response = await call_next(request)
        if is_admin_write and response.status_code < 400:
            clear_all_gateway_caches()
        return response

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

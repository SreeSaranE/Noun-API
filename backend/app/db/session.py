import ssl
from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import get_settings


def build_engine(database_url: str | None = None) -> AsyncEngine:
    """Create an async SQLAlchemy engine configured for PostgreSQL/Supabase or SQLite."""
    settings = get_settings()
    url = database_url or settings.database_url

    connect_args: dict[str, Any] = {}
    engine_kwargs: dict[str, Any] = {"echo": False, "pool_pre_ping": True}

    if url.startswith("sqlite"):
        engine_kwargs.pop("pool_pre_ping", None)
    else:
        if settings.database_ssl or "supabase" in url:
            ssl_ctx = ssl.create_default_context()
            connect_args["ssl"] = ssl_ctx
        if settings.database_pooler:
            # Required for Supabase Supavisor transaction pooling
            connect_args["statement_cache_size"] = 0
            connect_args["prepared_statement_cache_size"] = 0
        engine_kwargs["pool_size"] = settings.database_pool_size
        engine_kwargs["max_overflow"] = settings.database_max_overflow

    if connect_args:
        engine_kwargs["connect_args"] = connect_args

    return create_async_engine(url, **engine_kwargs)


engine = build_engine()
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session."""
    async with AsyncSessionLocal() as session:
        yield session

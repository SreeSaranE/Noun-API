import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.models import Application, RequestLog
from app.gateway.cache import daily_quota_cache, is_cache_hit


class InMemoryRateLimiter:
    """Lightweight sliding-window RPM and concurrency limiter for single-process deployments."""

    def __init__(self) -> None:
        self._rpm_windows: dict[str, deque[float]] = defaultdict(deque)
        self._concurrent: dict[str, int] = defaultdict(int)

    def check_rpm(self, app_id: str, rpm_limit: int | None) -> None:
        if rpm_limit is None:
            return
        now = time.monotonic()
        window = self._rpm_windows[app_id]
        cutoff = now - 60.0
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= rpm_limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "error": {
                        "message": f"Gateway application RPM limit ({rpm_limit}) exceeded",
                        "type": "rate_limit_error",
                        "source": "gateway",
                    }
                },
            )
        window.append(now)

    def acquire_concurrency_slot(self, app_id: str, max_concurrent: int | None) -> None:
        if max_concurrent is not None:
            current = self._concurrent[app_id]
            if current >= max_concurrent:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail={
                        "error": {
                            "message": f"Gateway concurrent request limit ({max_concurrent}) exceeded",
                            "type": "rate_limit_error",
                            "source": "gateway",
                        }
                    },
                )
        self._concurrent[app_id] += 1

    def release_concurrency_slot(self, app_id: str) -> None:
        self._concurrent[app_id] = max(0, self._concurrent[app_id] - 1)

    @asynccontextmanager
    async def concurrency_slot(self, app_id: str, max_concurrent: int | None):
        self.acquire_concurrency_slot(app_id, max_concurrent)
        try:
            yield
        finally:
            self.release_concurrency_slot(app_id)


rate_limiter = InMemoryRateLimiter()


def increment_daily_quota_cache(app_id: str, tokens: int) -> None:
    """Increment cached daily request/token counters after a completed request."""
    cached = daily_quota_cache.get(app_id)
    if is_cache_hit(cached):
        req_count, token_count = cached
        daily_quota_cache.set(app_id, (req_count + 1, token_count + max(0, tokens)))


async def enforce_daily_quotas(app: Application, db: AsyncSession) -> None:
    """Enforce application-level daily request and token limits via cache + PostgreSQL."""
    if app.rpd_limit is None and app.tpd_limit is None:
        return

    cached = daily_quota_cache.get(app.id)
    if is_cache_hit(cached):
        req_count, token_count = cached
    else:
        since = utc_now() - timedelta(days=1)
        stmt = select(
            func.count(RequestLog.id),
            func.coalesce(func.sum(RequestLog.total_tokens), 0),
        ).where(
            RequestLog.application_id == app.id,
            RequestLog.created_at >= since,
        )
        row = (await db.execute(stmt)).one()
        req_count = int(row[0] or 0)
        token_count = int(row[1] or 0)
        daily_quota_cache.set(app.id, (req_count, token_count))

    if app.rpd_limit is not None and req_count >= app.rpd_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "error": {
                    "message": f"Gateway application daily request limit ({app.rpd_limit}) exceeded",
                    "type": "rate_limit_error",
                    "source": "gateway",
                }
            },
        )

    if app.tpd_limit is not None and token_count >= app.tpd_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "error": {
                    "message": f"Gateway application daily token limit ({app.tpd_limit}) exceeded",
                    "type": "rate_limit_error",
                    "source": "gateway",
                }
            },
        )

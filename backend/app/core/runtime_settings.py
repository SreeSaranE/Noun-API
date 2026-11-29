from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Setting
from app.gateway.cache import is_cache_hit, settings_cache


@dataclass
class GatewayRuntimeSettings:
    log_request_content: bool
    max_retries: int
    timeout_seconds: float
    default_cooldown_seconds: int


async def get_gateway_runtime_settings(db: AsyncSession) -> GatewayRuntimeSettings:
    """Load effective gateway settings from cache or DB with env defaults as fallback."""
    cached = settings_cache.get("gateway_runtime")
    if is_cache_hit(cached):
        return cached

    env_defaults = get_settings()
    rows = (
        await db.execute(select(Setting).where(Setting.key.in_(["logging", "gateway"])))
    ).scalars().all()
    by_key = {row.key: row.value for row in rows if isinstance(row.value, dict)}

    log_val = by_key.get("logging", {})
    gw_val = by_key.get("gateway", {})

    result = GatewayRuntimeSettings(
        log_request_content=bool(log_val.get("log_request_content", False)),
        max_retries=int(gw_val.get("gateway_max_retries", env_defaults.gateway_max_retries)),
        timeout_seconds=float(
            gw_val.get(
                "gateway_default_timeout_seconds",
                env_defaults.gateway_default_timeout_seconds,
            )
        ),
        default_cooldown_seconds=int(
            gw_val.get(
                "gateway_default_cooldown_seconds",
                env_defaults.gateway_default_cooldown_seconds,
            )
        ),
    )
    settings_cache.set("gateway_runtime", result)
    return result

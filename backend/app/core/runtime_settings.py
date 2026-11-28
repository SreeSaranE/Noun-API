from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Setting


@dataclass
class GatewayRuntimeSettings:
    log_request_content: bool
    max_retries: int
    timeout_seconds: float
    default_cooldown_seconds: int


async def get_gateway_runtime_settings(db: AsyncSession) -> GatewayRuntimeSettings:
    """Load effective gateway settings from DB with env defaults as fallback."""
    env_defaults = get_settings()
    logging_row = await db.get(Setting, "logging")
    gateway_row = await db.get(Setting, "gateway")

    log_val = logging_row.value if logging_row and isinstance(logging_row.value, dict) else {}
    gw_val = gateway_row.value if gateway_row and isinstance(gateway_row.value, dict) else {}

    return GatewayRuntimeSettings(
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

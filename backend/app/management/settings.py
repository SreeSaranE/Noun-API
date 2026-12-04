from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.runtime_settings import get_gateway_runtime_settings
from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Setting, User
from app.db.session import get_db
from app.gateway.cache import settings_cache

router = APIRouter(prefix="/api/admin/settings", tags=["admin-settings"])


class GlobalSettingsResponse(BaseModel):
    log_request_content: bool = False
    gateway_max_retries: int = 3
    gateway_default_timeout_seconds: float = 60.0
    gateway_default_cooldown_seconds: int = 60


class GlobalSettingsUpdateRequest(BaseModel):
    log_request_content: bool | None = None
    gateway_max_retries: int | None = Field(default=None, ge=0, le=10)
    gateway_default_timeout_seconds: float | None = Field(default=None, ge=1.0, le=300.0)
    gateway_default_cooldown_seconds: int | None = Field(default=None, ge=5, le=3600)


@router.get("", response_model=GlobalSettingsResponse)
async def get_global_settings(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> GlobalSettingsResponse:
    effective = await get_gateway_runtime_settings(db)
    return GlobalSettingsResponse(
        log_request_content=effective.log_request_content,
        gateway_max_retries=effective.max_retries,
        gateway_default_timeout_seconds=effective.timeout_seconds,
        gateway_default_cooldown_seconds=effective.default_cooldown_seconds,
    )


@router.put("", response_model=GlobalSettingsResponse)
async def update_global_settings(
    body: GlobalSettingsUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> GlobalSettingsResponse:
    now = utc_now()
    if body.log_request_content is not None:
        row = await db.get(Setting, "logging")
        if row is None:
            db.add(
                Setting(
                    key="logging",
                    value={"log_request_content": body.log_request_content},
                    updated_at=now,
                )
            )
        else:
            row.value = {**row.value, "log_request_content": body.log_request_content}
            row.updated_at = now

    gw_updates: dict[str, int | float] = {}
    if body.gateway_max_retries is not None:
        gw_updates["gateway_max_retries"] = body.gateway_max_retries
    if body.gateway_default_timeout_seconds is not None:
        gw_updates["gateway_default_timeout_seconds"] = body.gateway_default_timeout_seconds
    if body.gateway_default_cooldown_seconds is not None:
        gw_updates["gateway_default_cooldown_seconds"] = body.gateway_default_cooldown_seconds

    if gw_updates:
        row = await db.get(Setting, "gateway")
        if row is None:
            db.add(Setting(key="gateway", value=gw_updates, updated_at=now))
        else:
            row.value = {**row.value, **gw_updates}
            row.updated_at = now

    await db.commit()
    settings_cache.delete("gateway_runtime")
    return await get_global_settings(_, db)

from datetime import datetime
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt_api_key, encrypt_api_key, mask_api_key
from app.core.security import get_current_admin
from app.core.url_safety import (
    validate_provider_base_url,
    validate_provider_base_url_async,
)
from app.db.base import utc_now
from app.db.models import Model, Provider, ProviderKey, RoutingPolicy, User
from app.db.session import get_db
from app.gateway.cache import TTLCache, is_cache_hit
from app.providers.base import ProviderError
from app.providers.registry import get_provider_adapter, list_supported_adapters

router = APIRouter(prefix="/api/admin", tags=["admin-providers"])
_available_models_cache: TTLCache[list["UpstreamModelResponse"]] = TTLCache(default_ttl=300.0)

StrategyType = Literal[
    "round_robin",
    "least_recently_used",
    "lowest_usage",
    "random",
    "priority",
]
KeyStatusType = Literal[
    "active",
    "disabled",
    "rate_limited",
    "quota_exhausted",
    "invalid",
    "cooldown",
    "error",
]


def _validate_optional_base_url(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    return validate_provider_base_url(stripped)


class ProviderCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    adapter_type: Literal["gemini", "nvidia_nim"]
    base_url: str | None = Field(default=None, max_length=512)
    key_selection_strategy: StrategyType = "round_robin"
    is_enabled: bool = True

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, value: str | None) -> str | None:
        return _validate_optional_base_url(value)


class ProviderUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    base_url: str | None = Field(default=None, max_length=512)
    key_selection_strategy: StrategyType | None = None
    is_enabled: bool | None = None
    reset_health: bool = False

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, value: str | None) -> str | None:
        return _validate_optional_base_url(value)


class ProviderResponse(BaseModel):
    id: str
    name: str
    adapter_type: str
    base_url: str
    key_selection_strategy: str
    is_enabled: bool
    health_status: str
    consecutive_failures: int
    circuit_open_until: datetime | None
    created_at: datetime


class ProviderKeyCreateRequest(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    api_key: str = Field(min_length=4, max_length=512)
    priority: int = Field(default=100, ge=1, le=10000)
    manual_quota_limit: int | None = Field(default=None, ge=1)
    notes: str | None = None


class ProviderKeyUpdateRequest(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    api_key: str | None = Field(default=None, min_length=4, max_length=512)
    priority: int | None = Field(default=None, ge=1, le=10000)
    status: KeyStatusType | None = None
    manual_quota_limit: int | None = Field(default=None, ge=1)
    notes: str | None = None


class ProviderKeyResponse(BaseModel):
    id: str
    provider_id: str
    label: str
    key_hint: str
    status: str
    priority: int
    cooldown_until: datetime | None
    manual_quota_limit: int | None
    total_requests: int
    successful_requests: int
    failed_requests: int
    rate_limit_events: int
    estimated_tokens: int
    last_used_at: datetime | None
    last_success_at: datetime | None
    last_failure_at: datetime | None
    notes: str | None
    created_at: datetime


class KeyTestResponse(BaseModel):
    valid: bool
    message: str
    status: str


class UpstreamModelResponse(BaseModel):
    id: str
    display_name: str | None = None
    context_limit: int | None = None


def _provider_to_response(p: Provider) -> ProviderResponse:
    return ProviderResponse(
        id=p.id,
        name=p.name,
        adapter_type=p.adapter_type,
        base_url=p.base_url,
        key_selection_strategy=p.key_selection_strategy,
        is_enabled=p.is_enabled,
        health_status=p.health_status,
        consecutive_failures=p.consecutive_failures,
        circuit_open_until=p.circuit_open_until,
        created_at=p.created_at,
    )


def _key_to_response(k: ProviderKey) -> ProviderKeyResponse:
    return ProviderKeyResponse(
        id=k.id,
        provider_id=k.provider_id,
        label=k.label,
        key_hint=k.key_hint,
        status=k.status,
        priority=k.priority,
        cooldown_until=k.cooldown_until,
        manual_quota_limit=k.manual_quota_limit,
        total_requests=k.total_requests,
        successful_requests=k.successful_requests,
        failed_requests=k.failed_requests,
        rate_limit_events=k.rate_limit_events,
        estimated_tokens=k.estimated_tokens,
        last_used_at=k.last_used_at,
        last_success_at=k.last_success_at,
        last_failure_at=k.last_failure_at,
        notes=k.notes,
        created_at=k.created_at,
    )


@router.get("/providers/adapters")
async def get_adapters(_: User = Depends(get_current_admin)) -> list[dict[str, str]]:
    return list_supported_adapters()


@router.get("/providers", response_model=list[ProviderResponse])
async def list_providers(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[ProviderResponse]:
    result = await db.execute(
        select(Provider)
        .where(Provider.deleted_at.is_(None))
        .order_by(Provider.created_at.asc())
    )
    return [_provider_to_response(p) for p in result.scalars().all()]


@router.post("/providers", response_model=ProviderResponse, status_code=status.HTTP_201_CREATED)
async def create_provider(
    body: ProviderCreateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ProviderResponse:
    existing = await db.execute(
        select(Provider).where(Provider.name == body.name, Provider.deleted_at.is_(None))
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Provider '{body.name}' already exists",
        )

    adapter = get_provider_adapter(body.adapter_type)
    provider = Provider(
        name=body.name,
        adapter_type=body.adapter_type,
        base_url=body.base_url or adapter.default_base_url,
        key_selection_strategy=body.key_selection_strategy,
        is_enabled=body.is_enabled,
    )
    db.add(provider)
    await db.commit()
    await db.refresh(provider)
    return _provider_to_response(provider)


@router.patch("/providers/{provider_id}", response_model=ProviderResponse)
async def update_provider(
    provider_id: str,
    body: ProviderUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ProviderResponse:
    provider = await db.get(Provider, provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    if body.name is not None and body.name != provider.name:
        existing = await db.execute(
            select(Provider).where(
                Provider.name == body.name,
                Provider.id != provider_id,
                Provider.deleted_at.is_(None),
            )
        )
        if existing.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Provider '{body.name}' already exists",
            )
        provider.name = body.name
    if body.base_url is not None:
        provider.base_url = body.base_url
    if body.key_selection_strategy is not None:
        provider.key_selection_strategy = body.key_selection_strategy
    if body.is_enabled is not None:
        provider.is_enabled = body.is_enabled
    if body.reset_health:
        provider.health_status = "healthy"
        provider.consecutive_failures = 0
        provider.circuit_open_until = None

    await db.commit()
    await db.refresh(provider)
    return _provider_to_response(provider)


@router.delete("/providers/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_provider(
    provider_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    provider = await db.get(Provider, provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    now = utc_now()
    provider.deleted_at = now
    provider.is_enabled = False
    await db.execute(
        update(ProviderKey)
        .where(ProviderKey.provider_id == provider_id, ProviderKey.deleted_at.is_(None))
        .values(deleted_at=now, status="disabled")
    )
    await db.execute(
        update(Model)
        .where(Model.provider_id == provider_id, Model.deleted_at.is_(None))
        .values(deleted_at=now, is_enabled=False)
    )
    await db.execute(
        update(RoutingPolicy)
        .where(RoutingPolicy.primary_provider_id == provider_id)
        .values(is_enabled=False)
    )
    await db.commit()


@router.get("/keys", response_model=list[ProviderKeyResponse])
async def list_all_keys(
    provider_id: str | None = None,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[ProviderKeyResponse]:
    stmt = (
        select(ProviderKey)
        .where(ProviderKey.deleted_at.is_(None))
        .order_by(ProviderKey.priority.asc(), ProviderKey.created_at.asc())
    )
    if provider_id is not None:
        stmt = stmt.where(ProviderKey.provider_id == provider_id)
    result = await db.execute(stmt)
    return [_key_to_response(k) for k in result.scalars().all()]


@router.post(
    "/providers/{provider_id}/keys",
    response_model=ProviderKeyResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_provider_key(
    provider_id: str,
    body: ProviderKeyCreateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ProviderKeyResponse:
    provider = await db.get(Provider, provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    key = ProviderKey(
        provider_id=provider_id,
        label=body.label,
        encrypted_key=encrypt_api_key(body.api_key),
        key_hint=mask_api_key(body.api_key),
        status="active",
        priority=body.priority,
        manual_quota_limit=body.manual_quota_limit,
        notes=body.notes,
    )
    db.add(key)
    await db.commit()
    await db.refresh(key)
    return _key_to_response(key)


@router.patch("/keys/{key_id}", response_model=ProviderKeyResponse)
async def update_provider_key(
    key_id: str,
    body: ProviderKeyUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ProviderKeyResponse:
    key = await db.get(ProviderKey, key_id)
    if key is None or key.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider key not found")

    if body.label is not None:
        key.label = body.label
    if body.api_key is not None:
        key.encrypted_key = encrypt_api_key(body.api_key)
        key.key_hint = mask_api_key(body.api_key)
    if body.priority is not None:
        key.priority = body.priority
    if body.status is not None:
        key.status = body.status
        if body.status == "active":
            key.cooldown_until = None
    if body.manual_quota_limit is not None or "manual_quota_limit" in body.model_fields_set:
        key.manual_quota_limit = body.manual_quota_limit
    if body.notes is not None or "notes" in body.model_fields_set:
        key.notes = body.notes

    await db.commit()
    await db.refresh(key)
    return _key_to_response(key)


@router.post("/keys/{key_id}/reset", response_model=ProviderKeyResponse)
async def reset_provider_key_status(
    key_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ProviderKeyResponse:
    key = await db.get(ProviderKey, key_id)
    if key is None or key.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider key not found")
    key.status = "active"
    key.cooldown_until = None
    await db.commit()
    await db.refresh(key)
    return _key_to_response(key)


@router.post("/keys/{key_id}/test", response_model=KeyTestResponse)
async def test_provider_key(
    key_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> KeyTestResponse:
    key = await db.get(ProviderKey, key_id)
    if key is None or key.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider key not found")
    provider = await db.get(Provider, key.provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    try:
        safe_base_url = await validate_provider_base_url_async(provider.base_url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    adapter = get_provider_adapter(provider.adapter_type)
    raw_key = decrypt_api_key(key.encrypted_key)

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
        try:
            valid, message, err_category = await adapter.test_key(client, safe_base_url, raw_key)
        except httpx.HTTPError as exc:
            return KeyTestResponse(
                valid=False,
                message=f"Connection error: {type(exc).__name__}",
                status=key.status,
            )

    if valid and key.status in ("invalid", "error"):
        key.status = "active"
        key.cooldown_until = None
        await db.commit()
    elif not valid and err_category == "invalid_key":
        key.status = "invalid"
        await db.commit()

    return KeyTestResponse(valid=valid, message=message, status=key.status)


@router.delete("/keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_provider_key(
    key_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    key = await db.get(ProviderKey, key_id)
    if key is None or key.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider key not found")
    key.deleted_at = utc_now()
    key.status = "disabled"
    await db.commit()


@router.get("/providers/{provider_id}/available-models", response_model=list[UpstreamModelResponse])
async def list_available_provider_models(
    provider_id: str,
    refresh: bool = False,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[UpstreamModelResponse]:
    provider = await db.get(Provider, provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    if not refresh:
        cached = _available_models_cache.get(provider_id)
        if is_cache_hit(cached):
            return cached

    try:
        safe_base_url = await validate_provider_base_url_async(provider.base_url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    keys_res = await db.execute(
        select(ProviderKey)
        .where(ProviderKey.provider_id == provider_id, ProviderKey.deleted_at.is_(None))
        .order_by(ProviderKey.priority.asc(), ProviderKey.created_at.asc())
    )
    all_keys = keys_res.scalars().all()
    if not all_keys:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Add an upstream API key for this provider first",
        )

    chosen_key = next((k for k in all_keys if k.status == "active"), all_keys[0])
    adapter = get_provider_adapter(provider.adapter_type)
    raw_key = decrypt_api_key(chosen_key.encrypted_key)

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
        try:
            items = await adapter.list_models(client, safe_base_url, raw_key)
        except ProviderError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=exc.message,
            ) from exc
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to fetch upstream models: {type(exc).__name__}",
            ) from exc

    result = [
        UpstreamModelResponse(
            id=item.id,
            display_name=item.display_name,
            context_limit=item.context_limit,
        )
        for item in items
    ]
    _available_models_cache.set(provider_id, result)
    return result

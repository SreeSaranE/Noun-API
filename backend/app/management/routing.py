from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_admin
from app.db.models import Provider, RoutingPolicy, User
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/routing", tags=["admin-routing"])

StrategyOverride = Literal[
    "round_robin",
    "least_recently_used",
    "lowest_usage",
    "random",
    "priority",
]


class RoutingPolicyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    model_pattern: str = Field(min_length=1, max_length=160)
    primary_provider_id: str
    fallback_provider_ids: list[str] | None = None
    strategy_override: StrategyOverride | None = None
    max_retries: int = Field(default=3, ge=0, le=10)
    timeout_seconds: float = Field(default=60.0, ge=1.0, le=300.0)
    is_enabled: bool = True


class RoutingPolicyUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    model_pattern: str | None = Field(default=None, min_length=1, max_length=160)
    primary_provider_id: str | None = None
    fallback_provider_ids: list[str] | None = None
    strategy_override: StrategyOverride | None = None
    max_retries: int | None = Field(default=None, ge=0, le=10)
    timeout_seconds: float | None = Field(default=None, ge=1.0, le=300.0)
    is_enabled: bool | None = None


class RoutingPolicyResponse(BaseModel):
    id: str
    name: str
    model_pattern: str
    primary_provider_id: str
    fallback_provider_ids: list[str] | None
    strategy_override: str | None
    max_retries: int
    timeout_seconds: float
    is_enabled: bool
    created_at: datetime


def _to_response(r: RoutingPolicy) -> RoutingPolicyResponse:
    return RoutingPolicyResponse(
        id=r.id,
        name=r.name,
        model_pattern=r.model_pattern,
        primary_provider_id=r.primary_provider_id,
        fallback_provider_ids=r.fallback_provider_ids,
        strategy_override=r.strategy_override,
        max_retries=r.max_retries,
        timeout_seconds=r.timeout_seconds,
        is_enabled=r.is_enabled,
        created_at=r.created_at,
    )


async def _validate_fallback_providers(
    db: AsyncSession, fallback_provider_ids: list[str] | None
) -> None:
    if not fallback_provider_ids:
        return
    found = set(
        (
            await db.execute(
                select(Provider.id).where(
                    Provider.id.in_(fallback_provider_ids),
                    Provider.deleted_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    )
    for fb_id in fallback_provider_ids:
        if fb_id not in found:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Fallback provider '{fb_id}' not found",
            )


@router.get("", response_model=list[RoutingPolicyResponse])
async def list_routing_policies(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[RoutingPolicyResponse]:
    res = await db.execute(select(RoutingPolicy).order_by(RoutingPolicy.created_at.desc()))
    return [_to_response(r) for r in res.scalars().all()]


@router.post("", response_model=RoutingPolicyResponse, status_code=status.HTTP_201_CREATED)
async def create_routing_policy(
    body: RoutingPolicyCreateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> RoutingPolicyResponse:
    provider = await db.get(Provider, body.primary_provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Primary provider not found"
        )

    existing = await db.execute(select(RoutingPolicy).where(RoutingPolicy.name == body.name))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Routing policy '{body.name}' already exists",
        )

    await _validate_fallback_providers(db, body.fallback_provider_ids)

    policy = RoutingPolicy(
        name=body.name,
        model_pattern=body.model_pattern,
        primary_provider_id=body.primary_provider_id,
        fallback_provider_ids=body.fallback_provider_ids,
        strategy_override=body.strategy_override,
        max_retries=body.max_retries,
        timeout_seconds=body.timeout_seconds,
        is_enabled=body.is_enabled,
    )
    db.add(policy)
    await db.commit()
    await db.refresh(policy)
    return _to_response(policy)


@router.patch("/{policy_id}", response_model=RoutingPolicyResponse)
async def update_routing_policy(
    policy_id: str,
    body: RoutingPolicyUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> RoutingPolicyResponse:
    policy = await db.get(RoutingPolicy, policy_id)
    if policy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routing policy not found")

    if body.name is not None:
        existing_name = await db.execute(
            select(RoutingPolicy).where(
                RoutingPolicy.name == body.name, RoutingPolicy.id != policy_id
            )
        )
        if existing_name.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Routing policy '{body.name}' already exists",
            )
        policy.name = body.name
    if body.model_pattern is not None:
        policy.model_pattern = body.model_pattern
    if body.primary_provider_id is not None:
        provider = await db.get(Provider, body.primary_provider_id)
        if provider is None or provider.deleted_at is not None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Primary provider not found"
            )
        policy.primary_provider_id = body.primary_provider_id
    if "fallback_provider_ids" in body.model_fields_set:
        await _validate_fallback_providers(db, body.fallback_provider_ids)
        policy.fallback_provider_ids = body.fallback_provider_ids
    if "strategy_override" in body.model_fields_set:
        policy.strategy_override = body.strategy_override
    if body.max_retries is not None:
        policy.max_retries = body.max_retries
    if body.timeout_seconds is not None:
        policy.timeout_seconds = body.timeout_seconds
    if body.is_enabled is not None:
        policy.is_enabled = body.is_enabled

    await db.commit()
    await db.refresh(policy)
    return _to_response(policy)


@router.delete("/{policy_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_routing_policy(
    policy_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    policy = await db.get(RoutingPolicy, policy_id)
    if policy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routing policy not found")
    await db.delete(policy)
    await db.commit()

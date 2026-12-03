from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Model, Provider, User
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/models", tags=["admin-models"])


class ModelCreateRequest(BaseModel):
    provider_id: str
    upstream_name: str = Field(min_length=1, max_length=160)
    alias: str | None = Field(default=None, max_length=160)
    is_enabled: bool = True
    context_limit: int | None = Field(default=None, ge=1)
    supports_streaming: bool = True
    supports_multimodal: bool = False
    input_cost_per_1m: float | None = Field(default=None, ge=0.0)
    output_cost_per_1m: float | None = Field(default=None, ge=0.0)


class ModelUpdateRequest(BaseModel):
    upstream_name: str | None = Field(default=None, min_length=1, max_length=160)
    alias: str | None = Field(default=None, max_length=160)
    is_enabled: bool | None = None
    context_limit: int | None = Field(default=None, ge=1)
    supports_streaming: bool | None = None
    supports_multimodal: bool | None = None
    input_cost_per_1m: float | None = Field(default=None, ge=0.0)
    output_cost_per_1m: float | None = Field(default=None, ge=0.0)


class ModelResponse(BaseModel):
    id: str
    provider_id: str
    upstream_name: str
    alias: str | None
    is_enabled: bool
    context_limit: int | None
    supports_streaming: bool
    supports_multimodal: bool
    input_cost_per_1m: float | None
    output_cost_per_1m: float | None
    created_at: datetime


def _to_response(m: Model) -> ModelResponse:
    return ModelResponse(
        id=m.id,
        provider_id=m.provider_id,
        upstream_name=m.upstream_name,
        alias=m.alias,
        is_enabled=m.is_enabled,
        context_limit=m.context_limit,
        supports_streaming=m.supports_streaming,
        supports_multimodal=m.supports_multimodal,
        input_cost_per_1m=m.input_cost_per_1m,
        output_cost_per_1m=m.output_cost_per_1m,
        created_at=m.created_at,
    )


@router.get("", response_model=list[ModelResponse])
async def list_models(
    provider_id: str | None = None,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[ModelResponse]:
    stmt = (
        select(Model)
        .where(Model.deleted_at.is_(None))
        .order_by(Model.created_at.desc())
    )
    if provider_id is not None:
        stmt = stmt.where(Model.provider_id == provider_id)
    res = await db.execute(stmt)
    return [_to_response(m) for m in res.scalars().all()]


@router.post("", response_model=ModelResponse, status_code=status.HTTP_201_CREATED)
async def create_model(
    body: ModelCreateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ModelResponse:
    provider = await db.get(Provider, body.provider_id)
    if provider is None or provider.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    if body.alias:
        existing_alias = await db.execute(
            select(Model).where(Model.alias == body.alias, Model.deleted_at.is_(None))
        )
        if existing_alias.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Model alias '{body.alias}' already exists",
            )

    model = Model(
        provider_id=body.provider_id,
        upstream_name=body.upstream_name,
        alias=body.alias or None,
        is_enabled=body.is_enabled,
        context_limit=body.context_limit,
        supports_streaming=body.supports_streaming,
        supports_multimodal=body.supports_multimodal,
        input_cost_per_1m=body.input_cost_per_1m,
        output_cost_per_1m=body.output_cost_per_1m,
    )
    db.add(model)
    await db.commit()
    await db.refresh(model)
    return _to_response(model)


@router.patch("/{model_id}", response_model=ModelResponse)
async def update_model(
    model_id: str,
    body: ModelUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ModelResponse:
    model = await db.get(Model, model_id)
    if model is None or model.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")

    if body.upstream_name is not None:
        model.upstream_name = body.upstream_name
    if "alias" in body.model_fields_set:
        new_alias = body.alias or None
        if new_alias:
            existing_alias = await db.execute(
                select(Model).where(
                    Model.alias == new_alias,
                    Model.id != model_id,
                    Model.deleted_at.is_(None),
                )
            )
            if existing_alias.scalar_one_or_none() is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Model alias '{new_alias}' already exists",
                )
        model.alias = new_alias
    if body.is_enabled is not None:
        model.is_enabled = body.is_enabled
    if "context_limit" in body.model_fields_set:
        model.context_limit = body.context_limit
    if body.supports_streaming is not None:
        model.supports_streaming = body.supports_streaming
    if body.supports_multimodal is not None:
        model.supports_multimodal = body.supports_multimodal
    if "input_cost_per_1m" in body.model_fields_set:
        model.input_cost_per_1m = body.input_cost_per_1m
    if "output_cost_per_1m" in body.model_fields_set:
        model.output_cost_per_1m = body.output_cost_per_1m

    await db.commit()
    await db.refresh(model)
    return _to_response(model)


@router.delete("/{model_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_model(
    model_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    model = await db.get(Model, model_id)
    if model is None or model.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")
    model.deleted_at = utc_now()
    model.is_enabled = False
    await db.commit()

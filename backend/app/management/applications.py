from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import generate_client_api_key, hash_client_api_key
from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Application, ApplicationKey, RequestLog, User
from app.db.session import get_db
from app.gateway.cache import auth_cache

router = APIRouter(prefix="/api/admin/applications", tags=["admin-applications"])


class ApplicationCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    allowed_providers: list[str] | None = None
    allowed_models: list[str] | None = None
    rpm_limit: int | None = Field(default=None, ge=1)
    rpd_limit: int | None = Field(default=None, ge=1)
    tpd_limit: int | None = Field(default=None, ge=1)
    max_concurrent: int | None = Field(default=None, ge=1)
    initial_key_label: str | None = Field(default=None, max_length=120)


class ApplicationUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    is_active: bool | None = None
    allowed_providers: list[str] | None = None
    allowed_models: list[str] | None = None
    rpm_limit: int | None = Field(default=None, ge=0)
    rpd_limit: int | None = Field(default=None, ge=0)
    tpd_limit: int | None = Field(default=None, ge=0)
    max_concurrent: int | None = Field(default=None, ge=0)


class ApplicationKeyInfo(BaseModel):
    id: str
    label: str
    key_prefix: str
    is_active: bool
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class ApplicationResponse(BaseModel):
    id: str
    name: str
    description: str | None
    is_active: bool
    allowed_providers: list[str] | None
    allowed_models: list[str] | None
    rpm_limit: int | None
    rpd_limit: int | None
    tpd_limit: int | None
    max_concurrent: int | None
    last_request_at: datetime | None
    created_at: datetime
    total_requests: int = 0
    total_tokens: int = 0
    keys: list[ApplicationKeyInfo] = []


class ApplicationCreateResponse(ApplicationResponse):
    generated_api_key: str


class CreateAppKeyRequest(BaseModel):
    label: str | None = Field(default=None, max_length=120)


def _default_key_label(now: datetime | None = None) -> str:
    ts = now or datetime.now(UTC)
    return ts.strftime("%Y-%m-%d %H:%M:%S UTC")


def _resolve_key_label(raw: str | None) -> str:
    cleaned = (raw or "").strip()
    return cleaned if cleaned else _default_key_label()


class GeneratedAppKeyResponse(BaseModel):
    key: ApplicationKeyInfo
    generated_api_key: str


def _key_info(k: ApplicationKey) -> ApplicationKeyInfo:
    return ApplicationKeyInfo(
        id=k.id,
        label=k.label,
        key_prefix=k.key_prefix,
        is_active=k.is_active,
        last_used_at=k.last_used_at,
        revoked_at=k.revoked_at,
        created_at=k.created_at,
    )


def _to_app_response(
    app: Application,
    keys: list[ApplicationKeyInfo],
    total_requests: int,
    total_tokens: int,
) -> ApplicationResponse:
    return ApplicationResponse(
        id=app.id,
        name=app.name,
        description=app.description,
        is_active=app.is_active,
        allowed_providers=app.allowed_providers,
        allowed_models=app.allowed_models,
        rpm_limit=app.rpm_limit,
        rpd_limit=app.rpd_limit,
        tpd_limit=app.tpd_limit,
        max_concurrent=app.max_concurrent,
        last_request_at=app.last_request_at,
        created_at=app.created_at,
        total_requests=total_requests,
        total_tokens=total_tokens,
        keys=keys,
    )


async def _build_app_response(app: Application, db: AsyncSession) -> ApplicationResponse:
    keys_res = await db.execute(
        select(ApplicationKey)
        .where(ApplicationKey.application_id == app.id)
        .order_by(ApplicationKey.created_at.desc())
    )
    keys = [_key_info(k) for k in keys_res.scalars().all()]

    stats_row = (
        await db.execute(
            select(
                func.count(RequestLog.id),
                func.coalesce(func.sum(RequestLog.total_tokens), 0),
            ).where(RequestLog.application_id == app.id)
        )
    ).one()

    return _to_app_response(
        app,
        keys=keys,
        total_requests=int(stats_row[0] or 0),
        total_tokens=int(stats_row[1] or 0),
    )


@router.get("", response_model=list[ApplicationResponse])
async def list_applications(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[ApplicationResponse]:
    res = await db.execute(
        select(Application)
        .where(Application.deleted_at.is_(None))
        .order_by(Application.created_at.desc())
    )
    apps = res.scalars().all()
    if not apps:
        return []

    app_ids = [a.id for a in apps]
    keys_res = await db.execute(
        select(ApplicationKey)
        .where(ApplicationKey.application_id.in_(app_ids))
        .order_by(ApplicationKey.created_at.desc())
    )
    keys_by_app: dict[str, list[ApplicationKeyInfo]] = {}
    for k in keys_res.scalars().all():
        keys_by_app.setdefault(k.application_id, []).append(_key_info(k))

    stats_rows = (
        await db.execute(
            select(
                RequestLog.application_id,
                func.count(RequestLog.id),
                func.coalesce(func.sum(RequestLog.total_tokens), 0),
            )
            .where(RequestLog.application_id.in_(app_ids))
            .group_by(RequestLog.application_id)
        )
    ).all()
    stats_by_app = {r[0]: (int(r[1] or 0), int(r[2] or 0)) for r in stats_rows}

    return [
        _to_app_response(
            a,
            keys=keys_by_app.get(a.id, []),
            total_requests=stats_by_app.get(a.id, (0, 0))[0],
            total_tokens=stats_by_app.get(a.id, (0, 0))[1],
        )
        for a in apps
    ]


@router.post("", response_model=ApplicationCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_application(
    body: ApplicationCreateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ApplicationCreateResponse:
    existing = await db.execute(
        select(Application).where(Application.name == body.name, Application.deleted_at.is_(None))
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Application '{body.name}' already exists",
        )

    app = Application(
        name=body.name,
        description=body.description,
        is_active=True,
        allowed_providers=body.allowed_providers,
        allowed_models=body.allowed_models,
        rpm_limit=body.rpm_limit,
        rpd_limit=body.rpd_limit,
        tpd_limit=body.tpd_limit,
        max_concurrent=body.max_concurrent,
    )
    db.add(app)
    await db.flush()

    raw_key, prefix = generate_client_api_key()
    app_key = ApplicationKey(
        application_id=app.id,
        label=_resolve_key_label(body.initial_key_label),
        key_prefix=prefix,
        key_hash=hash_client_api_key(raw_key),
        is_active=True,
    )
    db.add(app_key)
    await db.commit()
    await db.refresh(app)

    base = await _build_app_response(app, db)
    return ApplicationCreateResponse(**base.model_dump(), generated_api_key=raw_key)


@router.patch("/{application_id}", response_model=ApplicationResponse)
async def update_application(
    application_id: str,
    body: ApplicationUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> ApplicationResponse:
    app = await db.get(Application, application_id)
    if app is None or app.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found")

    if body.name is not None:
        if body.name != app.name:
            existing = await db.scalar(
                select(Application).where(
                    Application.name == body.name,
                    Application.id != application_id,
                    Application.deleted_at.is_(None),
                )
            )
            if existing is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An application with this name already exists",
                )
        app.name = body.name
    if "description" in body.model_fields_set:
        app.description = body.description
    if body.is_active is not None:
        app.is_active = body.is_active
    if "allowed_providers" in body.model_fields_set:
        app.allowed_providers = body.allowed_providers or None
    if "allowed_models" in body.model_fields_set:
        app.allowed_models = body.allowed_models or None
    if "rpm_limit" in body.model_fields_set:
        app.rpm_limit = body.rpm_limit or None
    if "rpd_limit" in body.model_fields_set:
        app.rpd_limit = body.rpd_limit or None
    if "tpd_limit" in body.model_fields_set:
        app.tpd_limit = body.tpd_limit or None
    if "max_concurrent" in body.model_fields_set:
        app.max_concurrent = body.max_concurrent or None

    await db.commit()
    await db.refresh(app)
    return await _build_app_response(app, db)


@router.delete("/{application_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_application(
    application_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    app = await db.get(Application, application_id)
    if app is None or app.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found")

    now = utc_now()
    app.deleted_at = now
    app.is_active = False

    keys_res = await db.execute(
        select(ApplicationKey).where(ApplicationKey.application_id == application_id)
    )
    key_hashes: list[str] = []
    for k in keys_res.scalars().all():
        k.is_active = False
        if k.revoked_at is None:
            k.revoked_at = now
        key_hashes.append(k.key_hash)

    await db.commit()
    for kh in key_hashes:
        auth_cache.delete(kh)


@router.post(
    "/{application_id}/keys",
    response_model=GeneratedAppKeyResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_application_key(
    application_id: str,
    body: CreateAppKeyRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> GeneratedAppKeyResponse:
    app = await db.get(Application, application_id)
    if app is None or app.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found")

    raw_key, prefix = generate_client_api_key()
    app_key = ApplicationKey(
        application_id=app.id,
        label=_resolve_key_label(body.label),
        key_prefix=prefix,
        key_hash=hash_client_api_key(raw_key),
        is_active=True,
    )
    db.add(app_key)
    await db.commit()
    await db.refresh(app_key)
    return GeneratedAppKeyResponse(key=_key_info(app_key), generated_api_key=raw_key)


@router.delete("/{application_id}/keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_application_key(
    application_id: str,
    key_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    app_key = await db.get(ApplicationKey, key_id)
    if app_key is None or app_key.application_id != application_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application key not found")

    key_hash = app_key.key_hash
    await db.delete(app_key)
    await db.commit()
    auth_cache.delete(key_hash)

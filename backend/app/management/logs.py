from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from app.core.label_maps import get_label_maps
from app.core.security import get_current_admin
from app.db.models import (
    Application,
    Provider,
    ProviderKey,
    RequestAttempt,
    RequestLog,
    User,
)
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/logs", tags=["admin-logs"])


class RequestLogItem(BaseModel):
    id: str
    application_id: str | None
    application_name: str | None
    provider_id: str | None
    provider_name: str | None
    provider_key_id: str | None
    provider_key_label: str | None
    model_requested: str
    model_resolved: str | None
    status: str
    http_status: int
    error_type: str | None
    error_message: str | None
    latency_ms: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    estimated_cost: float | None
    retry_count: int
    failover_occurred: bool
    is_streaming: bool
    created_at: datetime
    completed_at: datetime | None


class RequestLogPageResponse(BaseModel):
    total: int
    items: list[RequestLogItem]


class AttemptItem(BaseModel):
    id: str
    attempt_number: int
    provider_id: str | None
    provider_name: str | None
    provider_key_id: str | None
    provider_key_label: str | None
    http_status: int | None
    error_type: str | None
    error_detail: str | None
    latency_ms: int
    created_at: datetime


class RequestLogDetailResponse(RequestLogItem):
    request_payload: dict | None
    response_payload: dict | None
    attempts: list[AttemptItem]


async def _load_label_maps(
    db: AsyncSession,
) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    return await get_label_maps(db)


@router.get("", response_model=RequestLogPageResponse)
async def list_request_logs(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    application_id: str | None = None,
    provider_id: str | None = None,
    provider_key_id: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = None,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> RequestLogPageResponse:
    base_stmt = select(
        RequestLog,
        func.count(RequestLog.id).over().label("total_count"),
    ).options(
        load_only(
            RequestLog.id,
            RequestLog.application_id,
            RequestLog.provider_id,
            RequestLog.provider_key_id,
            RequestLog.model_requested,
            RequestLog.model_resolved,
            RequestLog.status,
            RequestLog.http_status,
            RequestLog.error_type,
            RequestLog.error_message,
            RequestLog.latency_ms,
            RequestLog.input_tokens,
            RequestLog.output_tokens,
            RequestLog.total_tokens,
            RequestLog.estimated_cost,
            RequestLog.retry_count,
            RequestLog.failover_occurred,
            RequestLog.is_streaming,
            RequestLog.created_at,
            RequestLog.completed_at,
        )
    )
    count_stmt = select(func.count(RequestLog.id))

    filters = []
    if application_id:
        filters.append(RequestLog.application_id == application_id)
    if provider_id:
        filters.append(RequestLog.provider_id == provider_id)
    if provider_key_id:
        filters.append(RequestLog.provider_key_id == provider_key_id)
    if status_filter:
        filters.append(RequestLog.status == status_filter)
    if search:
        pattern = f"%{search}%"
        filters.append(
            or_(
                RequestLog.id.ilike(pattern),
                RequestLog.model_requested.ilike(pattern),
                RequestLog.error_message.ilike(pattern),
            )
        )

    for f in filters:
        base_stmt = base_stmt.where(f)
        count_stmt = count_stmt.where(f)

    result_rows = (
        await db.execute(
            base_stmt.order_by(RequestLog.created_at.desc()).limit(limit).offset(offset)
        )
    ).all()
    if not result_rows:
        total = int((await db.scalar(count_stmt)) or 0) if offset > 0 else 0
        return RequestLogPageResponse(total=total, items=[])

    total = int(result_rows[0].total_count or 0)
    rows = [row[0] for row in result_rows]

    apps, provs, keys = await _load_label_maps(db)

    items = [
        RequestLogItem(
            id=r.id,
            application_id=r.application_id,
            application_name=apps.get(r.application_id) if r.application_id else None,
            provider_id=r.provider_id,
            provider_name=provs.get(r.provider_id) if r.provider_id else None,
            provider_key_id=r.provider_key_id,
            provider_key_label=keys.get(r.provider_key_id) if r.provider_key_id else None,
            model_requested=r.model_requested,
            model_resolved=r.model_resolved,
            status=r.status,
            http_status=r.http_status,
            error_type=r.error_type,
            error_message=r.error_message,
            latency_ms=r.latency_ms,
            input_tokens=r.input_tokens,
            output_tokens=r.output_tokens,
            total_tokens=r.total_tokens,
            estimated_cost=r.estimated_cost,
            retry_count=r.retry_count,
            failover_occurred=r.failover_occurred,
            is_streaming=r.is_streaming,
            created_at=r.created_at,
            completed_at=r.completed_at,
        )
        for r in rows
    ]
    return RequestLogPageResponse(total=total, items=items)


@router.get("/{request_id}", response_model=RequestLogDetailResponse)
async def get_request_log_detail(
    request_id: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> RequestLogDetailResponse:
    row = await db.get(RequestLog, request_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request log not found")

    apps, provs, keys = await _load_label_maps(db)

    att_rows = (
        await db.execute(
            select(RequestAttempt)
            .where(RequestAttempt.request_id == request_id)
            .order_by(RequestAttempt.attempt_number.asc())
        )
    ).scalars().all()

    attempts = [
        AttemptItem(
            id=a.id,
            attempt_number=a.attempt_number,
            provider_id=a.provider_id,
            provider_name=provs.get(a.provider_id) if a.provider_id else None,
            provider_key_id=a.provider_key_id,
            provider_key_label=keys.get(a.provider_key_id) if a.provider_key_id else None,
            http_status=a.http_status,
            error_type=a.error_type,
            error_detail=a.error_detail,
            latency_ms=a.latency_ms,
            created_at=a.created_at,
        )
        for a in att_rows
    ]

    return RequestLogDetailResponse(
        id=row.id,
        application_id=row.application_id,
        application_name=apps.get(row.application_id) if row.application_id else None,
        provider_id=row.provider_id,
        provider_name=provs.get(row.provider_id) if row.provider_id else None,
        provider_key_id=row.provider_key_id,
        provider_key_label=keys.get(row.provider_key_id) if row.provider_key_id else None,
        model_requested=row.model_requested,
        model_resolved=row.model_resolved,
        status=row.status,
        http_status=row.http_status,
        error_type=row.error_type,
        error_message=row.error_message,
        latency_ms=row.latency_ms,
        input_tokens=row.input_tokens,
        output_tokens=row.output_tokens,
        total_tokens=row.total_tokens,
        estimated_cost=row.estimated_cost,
        retry_count=row.retry_count,
        failover_occurred=row.failover_occurred,
        is_streaming=row.is_streaming,
        created_at=row.created_at,
        completed_at=row.completed_at,
        request_payload=row.request_payload,
        response_payload=row.response_payload,
        attempts=attempts,
    )

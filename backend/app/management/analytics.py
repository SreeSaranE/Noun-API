from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Application, Provider, ProviderKey, RequestLog, User
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/analytics", tags=["admin-analytics"])


class OverviewStatsResponse(BaseModel):
    total_requests: int
    successful_requests: int
    failed_requests: int
    total_tokens: int
    estimated_cost: float
    active_applications: int
    active_providers: int
    active_keys: int
    rate_limit_events: int
    avg_latency_ms: float


class TimeSeriesPoint(BaseModel):
    bucket: str
    requests: int
    errors: int
    tokens: int
    avg_latency_ms: float


class BreakdownItem(BaseModel):
    id: str
    label: str
    requests: int
    tokens: int
    errors: int
    estimated_cost: float


class UsageAnalyticsResponse(BaseModel):
    timeseries: list[TimeSeriesPoint]
    by_provider: list[BreakdownItem]
    by_application: list[BreakdownItem]
    by_model: list[BreakdownItem]
    by_key: list[BreakdownItem]


@router.get("/overview", response_model=OverviewStatsResponse)
async def get_overview(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> OverviewStatsResponse:
    req_row = (
        await db.execute(
            select(
                func.count(RequestLog.id),
                func.coalesce(func.sum(RequestLog.total_tokens), 0),
                func.coalesce(func.sum(RequestLog.estimated_cost), 0.0),
                func.coalesce(func.avg(RequestLog.latency_ms), 0.0),
            )
        )
    ).one()

    succ_count = await db.scalar(
        select(func.count(RequestLog.id)).where(RequestLog.status == "success")
    )
    active_apps = await db.scalar(
        select(func.count(Application.id)).where(Application.is_active.is_(True))
    )
    active_providers = await db.scalar(
        select(func.count(Provider.id)).where(Provider.is_enabled.is_(True))
    )
    active_keys = await db.scalar(
        select(func.count(ProviderKey.id)).where(ProviderKey.status == "active")
    )
    rate_limits = await db.scalar(
        select(func.coalesce(func.sum(ProviderKey.rate_limit_events), 0))
    )

    total_reqs = int(req_row[0] or 0)
    succ_reqs = int(succ_count or 0)
    return OverviewStatsResponse(
        total_requests=total_reqs,
        successful_requests=succ_reqs,
        failed_requests=max(0, total_reqs - succ_reqs),
        total_tokens=int(req_row[1] or 0),
        estimated_cost=round(float(req_row[2] or 0.0), 6),
        active_applications=int(active_apps or 0),
        active_providers=int(active_providers or 0),
        active_keys=int(active_keys or 0),
        rate_limit_events=int(rate_limits or 0),
        avg_latency_ms=round(float(req_row[3] or 0.0), 2),
    )


async def _query_breakdown(
    db: AsyncSession,
    group_col,
    filters: list,
    err_expr,
    fallback_id: str,
    label_lookup: dict[str, str] | None = None,
) -> list[BreakdownItem]:
    stmt = (
        select(
            group_col.label("group_id"),
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.sum(RequestLog.estimated_cost), 0.0).label("cost"),
        )
        .where(*filters)
        .group_by(group_col)
        .order_by(func.count(RequestLog.id).desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        BreakdownItem(
            id=(gid := row.group_id or fallback_id),
            label=label_lookup.get(gid, gid) if label_lookup else gid,
            requests=int(row.requests or 0),
            tokens=int(row.tokens or 0),
            errors=int(row.errors or 0),
            estimated_cost=round(float(row.cost or 0.0), 6),
        )
        for row in rows
    ]
    return sorted(items, key=lambda x: x.requests, reverse=True)


@router.get("/usage", response_model=UsageAnalyticsResponse)
async def get_usage_analytics(
    days: int = Query(default=7, ge=1, le=90),
    application_id: str | None = None,
    provider_id: str | None = None,
    provider_key_id: str | None = None,
    model: str | None = None,
    status: str | None = None,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> UsageAnalyticsResponse:
    since = utc_now() - timedelta(days=days)
    filters = [RequestLog.created_at >= since]
    if application_id:
        filters.append(RequestLog.application_id == application_id)
    if provider_id:
        filters.append(RequestLog.provider_id == provider_id)
    if provider_key_id:
        filters.append(RequestLog.provider_key_id == provider_key_id)
    if model:
        filters.append(RequestLog.model_requested == model)
    if status:
        filters.append(RequestLog.status == status)

    err_expr = case((RequestLog.status != "success", 1), else_=0)
    dialect_name = db.get_bind().dialect.name
    if dialect_name == "postgresql":
        fmt = "YYYY-MM-DD" if days > 2 else "YYYY-MM-DD HH24:00"
        bucket_expr = func.to_char(func.timezone("UTC", RequestLog.created_at), fmt)
    else:
        fmt = "%Y-%m-%d" if days > 2 else "%Y-%m-%d %H:00"
        bucket_expr = func.strftime(fmt, RequestLog.created_at)

    ts_stmt = (
        select(
            bucket_expr.label("bucket"),
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.avg(RequestLog.latency_ms), 0.0).label("avg_latency_ms"),
        )
        .where(*filters)
        .group_by(bucket_expr)
        .order_by(bucket_expr.asc())
    )
    ts_rows = (await db.execute(ts_stmt)).all()
    timeseries = [
        TimeSeriesPoint(
            bucket=str(row.bucket),
            requests=int(row.requests or 0),
            errors=int(row.errors or 0),
            tokens=int(row.tokens or 0),
            avg_latency_ms=round(float(row.avg_latency_ms or 0.0), 2),
        )
        for row in ts_rows
    ]

    # Lookup maps for human-readable labels (only id + name/label columns)
    providers = dict((await db.execute(select(Provider.id, Provider.name))).all())
    apps = dict((await db.execute(select(Application.id, Application.name))).all())
    keys = dict((await db.execute(select(ProviderKey.id, ProviderKey.label))).all())

    return UsageAnalyticsResponse(
        timeseries=timeseries,
        by_provider=await _query_breakdown(
            db, RequestLog.provider_id, filters, err_expr, "unknown", providers
        ),
        by_application=await _query_breakdown(
            db, RequestLog.application_id, filters, err_expr, "unknown", apps
        ),
        by_model=await _query_breakdown(
            db, RequestLog.model_requested, filters, err_expr, "unknown"
        ),
        by_key=await _query_breakdown(
            db, RequestLog.provider_key_id, filters, err_expr, "none", keys
        ),
    )

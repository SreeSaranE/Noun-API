from collections import defaultdict
from datetime import UTC, timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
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
    stmt = select(RequestLog).where(RequestLog.created_at >= since)
    if application_id:
        stmt = stmt.where(RequestLog.application_id == application_id)
    if provider_id:
        stmt = stmt.where(RequestLog.provider_id == provider_id)
    if provider_key_id:
        stmt = stmt.where(RequestLog.provider_key_id == provider_key_id)
    if model:
        stmt = stmt.where(RequestLog.model_requested == model)
    if status:
        stmt = stmt.where(RequestLog.status == status)

    logs = (await db.execute(stmt.order_by(RequestLog.created_at.asc()))).scalars().all()

    # Lookup maps for human-readable labels
    providers = {p.id: p.name for p in (await db.execute(select(Provider))).scalars().all()}
    apps = {a.id: a.name for a in (await db.execute(select(Application))).scalars().all()}
    keys = {k.id: k.label for k in (await db.execute(select(ProviderKey))).scalars().all()}

    ts_map: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"requests": 0, "errors": 0, "tokens": 0, "latency_sum": 0}
    )
    prov_map: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"requests": 0, "errors": 0, "tokens": 0, "cost": 0.0}
    )
    app_map: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"requests": 0, "errors": 0, "tokens": 0, "cost": 0.0}
    )
    model_map: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"requests": 0, "errors": 0, "tokens": 0, "cost": 0.0}
    )
    key_map: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"requests": 0, "errors": 0, "tokens": 0, "cost": 0.0}
    )

    for row in logs:
        dt = row.created_at
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        bucket = dt.strftime("%Y-%m-%d" if days > 2 else "%Y-%m-%d %H:00")
        is_err = 1 if row.status != "success" else 0
        cost = float(row.estimated_cost or 0.0)

        ts_map[bucket]["requests"] += 1
        ts_map[bucket]["errors"] += is_err
        ts_map[bucket]["tokens"] += row.total_tokens
        ts_map[bucket]["latency_sum"] += row.latency_ms

        for target, key_id in (
            (prov_map, row.provider_id or "unknown"),
            (app_map, row.application_id or "unknown"),
            (model_map, row.model_requested),
            (key_map, row.provider_key_id or "none"),
        ):
            target[key_id]["requests"] += 1
            target[key_id]["errors"] += is_err
            target[key_id]["tokens"] += row.total_tokens
            target[key_id]["cost"] = float(target[key_id]["cost"]) + cost

    timeseries = [
        TimeSeriesPoint(
            bucket=b,
            requests=int(v["requests"]),
            errors=int(v["errors"]),
            tokens=int(v["tokens"]),
            avg_latency_ms=round(float(v["latency_sum"]) / max(1, int(v["requests"])), 2),
        )
        for b, v in sorted(ts_map.items())
    ]

    def _to_breakdown(
        mapping: dict[str, dict[str, float | int]],
        label_lookup: dict[str, str] | None = None,
    ) -> list[BreakdownItem]:
        items = [
            BreakdownItem(
                id=k,
                label=label_lookup.get(k, k) if label_lookup else k,
                requests=int(v["requests"]),
                tokens=int(v["tokens"]),
                errors=int(v["errors"]),
                estimated_cost=round(float(v["cost"]), 6),
            )
            for k, v in mapping.items()
        ]
        return sorted(items, key=lambda x: x.requests, reverse=True)

    return UsageAnalyticsResponse(
        timeseries=timeseries,
        by_provider=_to_breakdown(prov_map, providers),
        by_application=_to_breakdown(app_map, apps),
        by_model=_to_breakdown(model_map),
        by_key=_to_breakdown(key_map, keys),
    )

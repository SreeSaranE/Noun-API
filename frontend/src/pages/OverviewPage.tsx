import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { cachedApiRequest } from "../api/cache";
import { ApiError } from "../api/client";
import type {
  ApplicationItem,
  BreakdownItem,
  OverviewStats,
  ProviderItem,
  ProviderKeyItem,
  UsageResponse,
} from "../api/types";
import { StatusBadge } from "../components/StatusBadge";
import { BentoTile } from "../components/ui/BentoTile";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "../components/ui/Chart";
import { EmptyState } from "../components/ui/EmptyState";
import { Select } from "../components/ui/Input";
import { KvCard } from "../components/ui/KvCard";
import { QuotaBar } from "../components/ui/QuotaBar";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import {
  SectionError,
  Skeleton,
  SkeletonListCard,
} from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { formatCompact, summarizeAppLimits } from "../utils/format";
import {
  buildRollingTimeSeries,
  getXAxisInterval,
  type TimeRangeWindow,
} from "../utils/timeseries";
import { getErrorMessage } from "../utils/validation";

const REQUESTS_CHART_CONFIG = {
  requests: { label: "Requests", color: "var(--chart-1)" },
  errors: { label: "Errors", color: "var(--chart-2)" },
} satisfies ChartConfig;

const TOKENS_CHART_CONFIG = {
  tokens: { label: "Tokens", color: "var(--chart-1)" },
} satisfies ChartConfig;

type WindowOption = TimeRangeWindow;
type BreakdownTab = "model" | "provider" | "app" | "key";
const AUTO_REFRESH_MS = 60_000;

function getGreeting(email?: string): string {
  const hour = new Date().getHours();
  const salutation =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const rawName = email?.split("@")[0]?.split(/[._-]/)[0] || "";
  const firstName = rawName
    ? rawName.charAt(0).toUpperCase() + rawName.slice(1)
    : "";
  return firstName ? `${salutation}, ${firstName}` : salutation;
}

export function OverviewPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"usage" | "rate_limits">("usage");
  const [days, setDays] = useState<WindowOption>("7");
  const [appFilter, setAppFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [chartMetric, setChartMetric] = useState<"requests" | "tokens">(
    "requests"
  );
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>("model");

  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [apps, setApps] = useState<ApplicationItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [windowNow, setWindowNow] = useState<Date>(() => new Date());
  const usageAbortRef = useRef<AbortController | null>(null);
  const usageReqIdRef = useRef(0);

  const loadStatic = useCallback(
    async (force = false) => {
      if (force) setRefreshing(true);
      setLoadError(null);
      try {
        const [ov, provs, pKeys, appList] = await Promise.all([
          cachedApiRequest<OverviewStats>("/api/admin/analytics/overview", {
            force,
          }),
          cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
          cachedApiRequest<ProviderKeyItem[]>("/api/admin/keys", { force }),
          cachedApiRequest<ApplicationItem[]>("/api/admin/applications", {
            force,
          }),
        ]);
        setStats(ov);
        setProviders(provs);
        setKeys(pKeys);
        setApps(appList);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load overview");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadStatic();
  }, [loadStatic]);

  const loadUsage = useCallback(
    async (
      windowDays: WindowOption,
      filters: { appId: string; providerId: string; status: string },
      force = false,
      silent = false
    ) => {
      usageAbortRef.current?.abort();
      const controller = new AbortController();
      usageAbortRef.current = controller;
      const reqId = ++usageReqIdRef.current;

      if (!silent) {
        setLoadingUsage(true);
        setUsageError(null);
      }
      try {
        const params = new URLSearchParams({ days: windowDays });
        if (filters.appId) params.set("application_id", filters.appId);
        if (filters.providerId) params.set("provider_id", filters.providerId);
        if (filters.status) params.set("status", filters.status);

        const res = await cachedApiRequest<UsageResponse>(
          `/api/admin/analytics/usage?${params.toString()}`,
          { force, requestOptions: { signal: controller.signal } }
        );
        if (reqId !== usageReqIdRef.current) return;
        setUsage(res);
        setWindowNow(new Date());
      } catch (err) {
        if (err instanceof ApiError && err.isAborted) return;
        if (reqId !== usageReqIdRef.current) return;
        if (!silent) {
          const message = getErrorMessage(err, "Failed to load usage");
          setUsageError(message);
          pushToast(message, "error");
        }
      } finally {
        if (reqId === usageReqIdRef.current && !silent) {
          setLoadingUsage(false);
        }
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadUsage(
      days,
      { appId: appFilter, providerId: providerFilter, status: statusFilter }
    );
    return () => {
      usageAbortRef.current?.abort();
    };
  }, [appFilter, days, loadUsage, providerFilter, statusFilter]);

  useEffect(() => {
    if (tab !== "usage") return;
    const refreshRollingWindow = () => {
      if (document.hidden) return;
      setWindowNow(new Date());
      void loadUsage(
        days,
        { appId: appFilter, providerId: providerFilter, status: statusFilter },
        true,
        true
      );
    };
    const timer = window.setInterval(refreshRollingWindow, AUTO_REFRESH_MS);
    const handleVisibility = () => {
      if (!document.hidden) refreshRollingWindow();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [appFilter, days, loadUsage, providerFilter, statusFilter, tab]);

  const handleManualRefresh = useCallback(async () => {
    await Promise.all([
      loadStatic(true),
      loadUsage(
        days,
        { appId: appFilter, providerId: providerFilter, status: statusFilter },
        true
      ),
    ]);
  }, [appFilter, days, loadStatic, loadUsage, providerFilter, statusFilter]);

  const hasActiveFilters = Boolean(appFilter || providerFilter || statusFilter);

  const gatewayStatus = useMemo<{
    label: string;
    tone: "success" | "warning" | "danger";
  }>(() => {
    if (loadError && !stats) {
      return { label: "Offline", tone: "danger" };
    }
    const enabledProviders = providers.filter((p) => p.is_enabled);
    const hasUnhealthy = enabledProviders.some(
      (p) => p.health_status !== "healthy"
    );
    if (hasUnhealthy) {
      return { label: "Degraded", tone: "warning" };
    }
    return { label: "Gateway", tone: "success" };
  }, [loadError, providers, stats]);

  const series = useMemo(
    () => buildRollingTimeSeries(usage?.timeseries || [], days, windowNow),
    [days, usage, windowNow]
  );

  const hasTrafficInWindow = useMemo(
    () =>
      series.some(
        (pt) => pt.requests > 0 || pt.errors > 0 || pt.tokens > 0
      ),
    [series]
  );

  const bucketLabels = useMemo(() => {
    const tickMap = new Map<string, string>();
    const tooltipMap = new Map<string, string>();
    for (const pt of series) {
      tickMap.set(pt.bucket, pt.label);
      tooltipMap.set(pt.bucket, pt.tooltipLabel);
    }
    return { tickMap, tooltipMap };
  }, [series]);

  const xAxisInterval = getXAxisInterval(days);
  const provMap = useMemo(
    () => new Map(providers.map((p) => [p.id, p.name])),
    [providers]
  );

  const successRate = useMemo(() => {
    if (!stats || stats.total_requests === 0) return 100;
    return (stats.successful_requests / stats.total_requests) * 100;
  }, [stats]);

  const errorRate =
    stats && stats.total_requests > 0
      ? ((stats.failed_requests / stats.total_requests) * 100).toFixed(1)
      : "0.0";

  const breakdownItems: BreakdownItem[] = useMemo(() => {
    if (!usage) return [];
    if (breakdownTab === "model") return usage.by_model || [];
    if (breakdownTab === "provider") return usage.by_provider || [];
    if (breakdownTab === "app") return usage.by_application || [];
    return usage.by_key || [];
  }, [usage, breakdownTab]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="text-[30px] leading-[36px] font-semibold tracking-[-0.025em] text-[var(--text)]">
          {getGreeting(user?.email)}
        </h1>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={refreshing}
          title="Refresh gateway overview"
          className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--surface)] px-3.5 text-[13px] font-medium text-[var(--text)] transition hover:opacity-85 cursor-pointer disabled:opacity-60"
        >
          <StatusDot tone={gatewayStatus.tone} />
          <span>{gatewayStatus.label}</span>
          <RefreshCw
            className={`h-3.5 w-3.5 text-[var(--text-secondary)] ${
              refreshing ? "animate-spin motion-reduce:animate-none" : ""
            }`}
          />
        </button>
      </div>

      {loadError && !stats ? (
        <SectionError message={loadError} onRetry={() => loadStatic(true)} />
      ) : (
        <>
          {/* Hero KPI Block */}
          <div className="space-y-3">
            {loading ? (
              <>
                <Skeleton className="h-16 w-48" />
                <div className="flex gap-2">
                  <Skeleton className="h-7 w-28" />
                  <Skeleton className="h-7 w-28" />
                  <Skeleton className="h-7 w-20" />
                </div>
              </>
            ) : (
              <>
                <div className="flex items-baseline gap-3">
                  <span className="text-[56px] sm:text-[64px] leading-[1.1] font-normal tracking-[-0.04em] text-[var(--text)] tabular-nums">
                    {successRate % 1 === 0
                      ? `${successRate.toFixed(0)}%`
                      : `${successRate.toFixed(1)}%`}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-[13px] font-medium"
                    style={{
                      color:
                        successRate >= 95 ? "var(--success)" : "var(--danger)",
                    }}
                  >
                    {successRate >= 95 ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )}
                    success
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)] tabular-nums">
                    {formatCompact(stats?.total_requests ?? 0)} Requests
                  </span>
                  <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)] tabular-nums">
                    {formatCompact(stats?.total_tokens ?? 0)} Tokens
                  </span>
                  <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 font-mono text-[12px] font-medium text-[var(--text)] tabular-nums">
                    ${(stats?.estimated_cost ?? 0).toFixed(4)}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Bento + Gateway Status Row */}
          {loading ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="grid grid-cols-2 gap-3 lg:col-span-6">
                <Skeleton className="h-[132px] w-full rounded-[18px]" />
                <Skeleton className="h-[132px] w-full rounded-[18px]" />
              </div>
              <Skeleton className="h-[132px] w-full rounded-[18px] lg:col-span-6" />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="grid grid-cols-2 gap-3 lg:col-span-6">
                <BentoTile
                  label="Latency"
                  value={`${stats?.avg_latency_ms ?? 0}ms`}
                  caption="Average gateway response"
                  className="min-h-[132px]"
                />
                <BentoTile
                  label="Rate limits"
                  value={stats?.rate_limit_events ?? 0}
                  unit="429s"
                  caption={`${stats?.active_keys ?? 0} active upstream keys`}
                  className="min-h-[132px]"
                />
              </div>

              <KvCard
                title="Gateway Status"
                className="lg:col-span-6"
                rows={[
                  { label: "Error rate", value: `${errorRate}%` },
                  {
                    label: "Active providers",
                    value: stats?.active_providers ?? 0,
                  },
                  {
                    label: "Active applications",
                    value: stats?.active_applications ?? 0,
                  },
                ]}
              />
            </div>
          )}

          {/* Controls & Filters Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {tab === "usage" && (
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={appFilter}
                  onChange={(e) => setAppFilter(e.target.value)}
                  className="w-auto min-w-[140px] max-w-[180px] [&_select]:h-9 [&_select]:pl-2.5 [&_select]:pr-8 [&_select]:text-[13px]"
                  aria-label="Filter by application"
                >
                  <option value="">All Applications</option>
                  {apps.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
                <Select
                  value={providerFilter}
                  onChange={(e) => setProviderFilter(e.target.value)}
                  className="w-auto min-w-[130px] max-w-[170px] [&_select]:h-9 [&_select]:pl-2.5 [&_select]:pr-8 [&_select]:text-[13px]"
                  aria-label="Filter by provider"
                >
                  <option value="">All Providers</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-auto min-w-[120px] [&_select]:h-9 [&_select]:pl-2.5 [&_select]:pr-8 [&_select]:text-[13px]"
                  aria-label="Filter by status"
                >
                  <option value="">All Statuses</option>
                  <option value="success">Success</option>
                  <option value="error">Error</option>
                  <option value="rate_limited">Rate Limited</option>
                </Select>
                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAppFilter("");
                      setProviderFilter("");
                      setStatusFilter("");
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            )}

            <div className="ml-auto flex shrink-0 items-center gap-2">
              {tab === "usage" && (
                <SegmentedControl<WindowOption>
                  ariaLabel="Time window"
                  value={days}
                  onChange={setDays}
                  options={[
                    { value: "1", label: "24h" },
                    { value: "7", label: "7d" },
                    { value: "30", label: "30d" },
                  ]}
                />
              )}

              <SegmentedControl<"usage" | "rate_limits">
                ariaLabel="Overview mode"
                value={tab}
                onChange={setTab}
                options={[
                  { value: "usage", label: "Usage" },
                  { value: "rate_limits", label: "Rate Limits" },
                ]}
              />
            </div>
          </div>

          {tab === "usage" ? (
            <div className="space-y-4">
              {/* Traffic Chart Card */}
              <Card variant="surface" className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                      {chartMetric === "requests"
                        ? "Requests & Errors"
                        : "Token Usage"}
                    </h2>
                    <p className="text-[13px] text-[var(--text-secondary)]">
                      Gateway volume over the last{" "}
                      {days === "1" ? "24 hours" : `${days} days`}
                    </p>
                  </div>
                  <SegmentedControl<"requests" | "tokens">
                    size="sm"
                    variant="inverted"
                    ariaLabel="Chart metric"
                    value={chartMetric}
                    onChange={setChartMetric}
                    options={[
                      { value: "requests", label: "Reqs" },
                      { value: "tokens", label: "Tokens" },
                    ]}
                  />
                </div>

                {loadingUsage ? (
                  <Skeleton className="h-64 w-full" />
                ) : usageError ? (
                  <SectionError
                    message={usageError}
                    onRetry={() =>
                      loadUsage(
                        days,
                        {
                          appId: appFilter,
                          providerId: providerFilter,
                          status: statusFilter,
                        },
                        true
                      )
                    }
                  />
                ) : !hasTrafficInWindow ? (
                  <EmptyState
                    title={
                      hasActiveFilters
                        ? "No usage data for this filter"
                        : "No traffic recorded yet"
                    }
                    description={
                      hasActiveFilters
                        ? "Adjust or clear the filters above to view gateway traffic."
                        : "Send requests through /v1/chat/completions to populate usage charts."
                    }
                  />
                ) : chartMetric === "requests" ? (
                  <ChartContainer
                    config={REQUESTS_CHART_CONFIG}
                    ariaLabel="Gateway requests and errors over time"
                    className="h-64"
                  >
                    <BarChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="var(--separator)"
                      />
                      <XAxis
                        dataKey="bucket"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        interval={xAxisInterval}
                        tickFormatter={(val: string) =>
                          bucketLabels.tickMap.get(val) ?? val
                        }
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={44}
                        tickFormatter={formatCompact}
                      />
                      <ChartTooltip
                        cursor={{ fill: "var(--card)", opacity: 0.5 }}
                        content={
                          <ChartTooltipContent
                            indicator="dot"
                            labelFormatter={(val) =>
                              bucketLabels.tooltipMap.get(val) ?? val
                            }
                          />
                        }
                      />
                      <Bar
                        dataKey="requests"
                        fill="var(--color-requests)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey="errors"
                        fill="var(--color-errors)"
                        radius={[4, 4, 0, 0]}
                      />
                      <ChartLegend content={<ChartLegendContent />} />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <ChartContainer
                    config={TOKENS_CHART_CONFIG}
                    ariaLabel="Gateway token usage over time"
                    className="h-64"
                  >
                    <BarChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="var(--separator)"
                      />
                      <XAxis
                        dataKey="bucket"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        interval={xAxisInterval}
                        tickFormatter={(val: string) =>
                          bucketLabels.tickMap.get(val) ?? val
                        }
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={48}
                        tickFormatter={formatCompact}
                      />
                      <ChartTooltip
                        cursor={{ fill: "var(--card)", opacity: 0.5 }}
                        content={
                          <ChartTooltipContent
                            indicator="dot"
                            labelFormatter={(val) =>
                              bucketLabels.tooltipMap.get(val) ?? val
                            }
                          />
                        }
                      />
                      <Bar
                        dataKey="tokens"
                        fill="var(--color-tokens)"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ChartContainer>
                )}
              </Card>

              {/* 4-Tab Breakdown Card */}
              <Card variant="surface" className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                    Breakdown
                  </h2>

                  <SegmentedControl<BreakdownTab>
                    size="sm"
                    variant="inverted"
                    ariaLabel="Breakdown dimension"
                    value={breakdownTab}
                    onChange={setBreakdownTab}
                    options={[
                      { value: "model", label: "Model" },
                      { value: "provider", label: "Provider" },
                      { value: "app", label: "App" },
                      { value: "key", label: "Key" },
                    ]}
                  />
                </div>

                {loadingUsage ? (
                  <SkeletonListCard rows={3} />
                ) : breakdownItems.length === 0 ? (
                  <div className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
                    No usage recorded in this window.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {breakdownItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-4 py-3 text-[13px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--text)]">
                            {item.label}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            {formatCompact(item.requests)} reqs
                            {item.errors > 0 && (
                              <span className="text-[var(--danger)]">
                                {" "}
                                · {item.errors} err
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-medium text-[var(--text)]">
                            {formatCompact(item.tokens)} tok
                          </div>
                          <div className="font-mono text-[12px] text-[var(--text-secondary)]">
                            ${item.estimated_cost.toFixed(4)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Key Quotas */}
              <div className="space-y-2.5">
                <BlockLabel>Key Quotas</BlockLabel>
                {keys.length === 0 ? (
                  <EmptyState
                    title="No upstream keys configured"
                    description="Add a provider and upstream API keys to track token quotas."
                  />
                ) : (
                  <Card
                    variant="surface"
                    className="divide-y divide-[var(--separator)] px-4"
                  >
                    {keys.map((k) => (
                      <div key={k.id} className="space-y-2.5 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-[14px] font-medium text-[var(--text)]">
                                {k.label}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                                {k.key_hint}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                              {provMap.get(k.provider_id) || k.provider_id} ·{" "}
                              {formatCompact(k.successful_requests)}/
                              {formatCompact(k.total_requests)} reqs
                              {k.rate_limit_events > 0
                                ? ` · ${k.rate_limit_events} 429s`
                                : ""}
                            </div>
                          </div>
                          <StatusBadge status={k.status} />
                        </div>
                        <QuotaBar
                          used={k.estimated_tokens}
                          limit={k.manual_quota_limit}
                        />
                      </div>
                    ))}
                  </Card>
                )}
              </div>

              {/* Application Limits */}
              <div className="space-y-2.5">
                <BlockLabel>Application Limits</BlockLabel>
                {apps.length === 0 ? (
                  <EmptyState
                    title="No applications registered"
                    description="Create an application to configure RPM, RPD, TPD, and concurrency limits."
                  />
                ) : (
                  <Card
                    variant="surface"
                    className="divide-y divide-[var(--separator)] px-4"
                  >
                    {apps.map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium text-[var(--text)]">
                            {a.name}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            {summarizeAppLimits(a)}
                          </div>
                        </div>
                        <StatusBadge status={a.is_active ? "active" : "disabled"} />
                      </div>
                    ))}
                  </Card>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

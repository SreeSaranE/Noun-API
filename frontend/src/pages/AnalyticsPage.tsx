import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { cachedApiRequest } from "../api/cache";
import { ApiError, apiRequest } from "../api/client";
import type { ApplicationItem, ProviderItem, UsageResponse } from "../api/types";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Card } from "../components/ui/Card";
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "../components/ui/Chart";
import { EmptyState } from "../components/ui/EmptyState";
import { Select } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, Skeleton } from "../components/ui/Skeleton";
import { useToast } from "../context/ToastContext";
import { formatCompact } from "../utils/format";
import { getErrorMessage } from "../utils/validation";

const TOKENS_CHART_CONFIG = {
  tokens: {
    label: "Tokens",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

type WindowOption = "1" | "7" | "30";

export function AnalyticsPage() {
  const { pushToast } = useToast();
  const [days, setDays] = useState<WindowOption>("7");
  const [appFilter, setAppFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [data, setData] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    Promise.all([
      cachedApiRequest<ApplicationItem[]>("/api/admin/applications"),
      cachedApiRequest<ProviderItem[]>("/api/admin/providers"),
    ])
      .then(([a, p]) => {
        setApps(a);
        setProviders(p);
      })
      .catch((err) =>
        pushToast(getErrorMessage(err, "Failed to load filter options"), "error")
      );
  }, [pushToast]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams({ days });
    if (appFilter) params.set("application_id", appFilter);
    if (providerFilter) params.set("provider_id", providerFilter);
    if (statusFilter) params.set("status", statusFilter);

    apiRequest<UsageResponse>(`/api/admin/analytics/usage?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => {
        setData(res);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.isAborted) return;
        const message = getErrorMessage(err, "Failed to load analytics");
        setLoadError(message);
        pushToast(message, "error");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [appFilter, days, providerFilter, pushToast, reloadNonce, statusFilter]);

  const series = data?.timeseries || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle="Filtered token consumption, request volume, cost, and breakdowns."
        actions={
          <SegmentedControl<WindowOption>
            size="sm"
            ariaLabel="Timeframe"
            value={days}
            onChange={setDays}
            options={[
              { value: "1", label: "24h" },
              { value: "7", label: "7d" },
              { value: "30", label: "30d" },
            ]}
          />
        }
      />

      <div className="flex flex-wrap items-center gap-2.5">
        <Select
          value={appFilter}
          onChange={(e) => setAppFilter(e.target.value)}
          className="w-auto min-w-[160px]"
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
          className="w-auto min-w-[150px]"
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
          className="w-auto min-w-[140px]"
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="success">Success</option>
          <option value="error">Error</option>
          <option value="rate_limited">Rate Limited</option>
        </Select>
      </div>

      {loadError && (
        <SectionError
          message={loadError}
          onRetry={() => setReloadNonce((n) => n + 1)}
        />
      )}

      {(!loadError || data) && (
        <>
          <Card variant="surface" className="p-5">
            <div className="mb-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                Tokens Over Time
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Total tokens processed per time bucket
              </p>
            </div>
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : series.length === 0 ? (
              <EmptyState
                title="No usage data for this filter"
                description="Adjust the filters above or send traffic through the gateway."
              />
            ) : (
              <ChartContainer
                config={TOKENS_CHART_CONFIG}
                ariaLabel="Tokens processed over time"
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
                    minTickGap={24}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tickFormatter={formatCompact}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--card)", opacity: 0.5 }}
                    content={<ChartTooltipContent indicator="dot" />}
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

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { title: "By Provider", items: data?.by_provider || [] },
              { title: "By Application", items: data?.by_application || [] },
              { title: "By Model", items: data?.by_model || [] },
              { title: "By API Key", items: data?.by_key || [] },
            ].map((section) => (
              <div key={section.title} className="space-y-2">
                <BlockLabel>{section.title}</BlockLabel>
                <Card variant="surface" className="px-4 py-2">
                  {loading ? (
                    <div className="space-y-2.5 py-2">
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-5/6" />
                      <Skeleton className="h-4 w-4/6" />
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)] text-[13px]">
                      {section.items.length === 0 ? (
                        <div className="py-3 text-[var(--text-tertiary)]">
                          No data
                        </div>
                      ) : (
                        section.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <span className="truncate font-medium text-[var(--text)]">
                              {item.label}
                            </span>
                            <span className="shrink-0 text-right text-[var(--text-secondary)] tabular-nums">
                              {formatCompact(item.requests)} reqs ·{" "}
                              {formatCompact(item.tokens)} tok
                              {item.errors > 0 && (
                                <span className="text-[var(--danger)]">
                                  {" "}
                                  · {item.errors} err
                                </span>
                              )}
                              {item.estimated_cost > 0 && (
                                <span className="ml-1.5 font-mono text-[12px] text-[var(--text)]">
                                  ${item.estimated_cost.toFixed(4)}
                                </span>
                              )}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </Card>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

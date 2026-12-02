import { useCallback, useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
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
import { PageHeader } from "../components/ui/PageHeader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/Table";
import { useToast } from "../context/ToastContext";

interface OverviewStats {
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  total_tokens: number;
  estimated_cost: number;
  active_applications: number;
  active_providers: number;
  active_keys: number;
  rate_limit_events: number;
  avg_latency_ms: number;
}

interface TimeSeriesPoint {
  bucket: string;
  requests: number;
  errors: number;
  tokens: number;
  avg_latency_ms: number;
}

interface BreakdownItem {
  id: string;
  label: string;
  requests: number;
  tokens: number;
  errors: number;
  estimated_cost: number;
}

interface UsageResponse {
  timeseries: TimeSeriesPoint[];
  by_provider: BreakdownItem[];
  by_application: BreakdownItem[];
  by_model: BreakdownItem[];
}

interface ProviderItem {
  id: string;
  name: string;
  health_status: string;
  key_selection_strategy: string;
}

interface ProviderKeyItem {
  id: string;
  provider_id: string;
  label: string;
  key_hint: string;
  status: string;
  manual_quota_limit: number | null;
  total_requests: number;
  successful_requests: number;
  rate_limit_events: number;
  estimated_tokens: number;
}

interface ApplicationItem {
  id: string;
  name: string;
  is_active: boolean;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpd_limit: number | null;
  max_concurrent: number | null;
  total_requests: number;
  total_tokens: number;
}

const REQUESTS_CHART_CONFIG = {
  requests: { label: "Requests", color: "var(--chart-1)" },
  errors: { label: "Errors", color: "var(--chart-2)" },
} satisfies ChartConfig;

const TOKENS_CHART_CONFIG = {
  tokens: { label: "Tokens", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function OverviewPage() {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"usage" | "rate_limits">("usage");
  const [days, setDays] = useState(7);
  const [chartMetric, setChartMetric] = useState<"requests" | "tokens">("requests");
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadStatic = useCallback(async () => {
    try {
      const [ov, provs, pKeys, appList] = await Promise.all([
        apiRequest<OverviewStats>("/api/admin/analytics/overview"),
        apiRequest<ProviderItem[]>("/api/admin/providers"),
        apiRequest<ProviderKeyItem[]>("/api/admin/keys"),
        apiRequest<ApplicationItem[]>("/api/admin/applications"),
      ]);
      setStats(ov);
      setProviders(provs);
      setKeys(pKeys);
      setApps(appList);
    } catch (err: any) {
      pushToast(err.message || "Failed to load overview", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadStatic();
  }, [loadStatic]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<UsageResponse>(`/api/admin/analytics/usage?days=${days}`)
      .then((res) => {
        if (!cancelled) setUsage(res);
      })
      .catch((err: any) => {
        if (!cancelled) pushToast(err.message || "Failed to load usage", "error");
      });
    return () => {
      cancelled = true;
    };
  }, [days, pushToast]);

  if (loading) {
    return (
      <div className="text-[14px] text-[var(--text-secondary)]">
        Loading overview...
      </div>
    );
  }

  const series = usage?.timeseries || [];
  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));
  const errorRate =
    stats && stats.total_requests > 0
      ? ((stats.failed_requests / stats.total_requests) * 100).toFixed(1)
      : "0.0";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle="Monitor API usage, token consumption, and active rate limits."
        actions={
          <div className="flex items-center gap-2">

            {tab === "usage" && (
              <Select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="w-36"
              >
                <option value={1}>Last 24 hours</option>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
              </Select>
            )}

            <div className="inline-flex shrink-0 rounded-lg border border-[var(--separator)] bg-[var(--card)] p-0.5">
              <button
                type="button"
                onClick={() => setTab("usage")}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition ${
                  tab === "usage"
                    ? "bg-[var(--surface)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text)]"
                }`}
              >
                Usage
              </button>
              <button
                type="button"
                onClick={() => setTab("rate_limits")}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition ${
                  tab === "rate_limits"
                    ? "bg-[var(--surface)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text)]"
                }`}
              >
                Rate Limits
              </button>
            </div>
          </div>
        }
      />

      {tab === "usage" ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card className="p-4">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Total Requests
              </div>
              <div className="mt-1 text-[24px] font-bold tracking-tight text-[var(--text)]">
                {(stats?.total_requests ?? 0).toLocaleString()}
              </div>
              <div className="mt-1 text-[12px] text-[var(--text-tertiary)]">
                {stats?.successful_requests ?? 0} succeeded · {errorRate}% error rate
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Total Tokens
              </div>
              <div className="mt-1 text-[24px] font-bold tracking-tight text-[var(--text)]">
                {(stats?.total_tokens ?? 0).toLocaleString()}
              </div>
              <div className="mt-1 text-[12px] text-[var(--text-tertiary)]">
                Est. cost ${(stats?.estimated_cost ?? 0).toFixed(4)}
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Avg Latency
              </div>
              <div className="mt-1 text-[24px] font-bold tracking-tight text-[var(--text)]">
                {stats?.avg_latency_ms ?? 0} ms
              </div>
              <div className="mt-1 text-[12px] text-[var(--text-tertiary)]">
                {stats?.active_applications ?? 0} active applications
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                429 Rate Limits
              </div>
              <div className="mt-1 text-[24px] font-bold tracking-tight text-[var(--text)]">
                {stats?.rate_limit_events ?? 0}
              </div>
              <div className="mt-1 text-[12px] text-[var(--text-tertiary)]">
                {stats?.active_providers ?? 0} providers · {stats?.active_keys ?? 0} active keys
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--text)]">
                  {chartMetric === "requests" ? "Requests & Errors" : "Token Consumption"}
                </h2>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Gateway volume over the last {days === 1 ? "24 hours" : `${days} days`}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--separator)] bg-[var(--surface)] p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMetric("requests")}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                    chartMetric === "requests"
                      ? "bg-[var(--card)] text-[var(--text)] shadow-xs"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Requests
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric("tokens")}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                    chartMetric === "tokens"
                      ? "bg-[var(--card)] text-[var(--text)] shadow-xs"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Tokens
                </button>
              </div>
            </div>

            {series.length === 0 ? (
              <EmptyState
                title="No traffic recorded yet"
                description="Send requests through /v1/chat/completions to populate usage charts."
              />
            ) : chartMetric === "requests" ? (
              <ChartContainer config={REQUESTS_CHART_CONFIG} className="h-72">
                <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="fillRequests" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-requests)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--color-requests)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="fillErrors" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-errors)" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="var(--color-errors)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--separator)" />
                  <XAxis dataKey="bucket" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={40} />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent indicator="dot" />}
                  />
                  <Area
                    dataKey="requests"
                    type="monotone"
                    fill="url(#fillRequests)"
                    stroke="var(--color-requests)"
                    strokeWidth={2}
                  />
                  <Area
                    dataKey="errors"
                    type="monotone"
                    fill="url(#fillErrors)"
                    stroke="var(--color-errors)"
                    strokeWidth={2}
                  />
                  <ChartLegend content={<ChartLegendContent />} />
                </AreaChart>
              </ChartContainer>
            ) : (
              <ChartContainer config={TOKENS_CHART_CONFIG} className="h-72">
                <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="fillTokens" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-tokens)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--color-tokens)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--separator)" />
                  <XAxis dataKey="bucket" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={48} />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent indicator="dot" />}
                  />
                  <Area
                    dataKey="tokens"
                    type="monotone"
                    fill="url(#fillTokens)"
                    stroke="var(--color-tokens)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ChartContainer>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-[18px] font-semibold text-[var(--text)]">
              Usage by Model
            </h2>
            <Table className="text-[13px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-0">Model</TableHead>
                  <TableHead>Requests</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead>Errors</TableHead>
                  <TableHead className="pr-0 text-right">Est. Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(usage?.by_model || []).map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="pl-0 font-mono text-[12px] font-medium">
                      {m.label}
                    </TableCell>
                    <TableCell>{m.requests.toLocaleString()}</TableCell>
                    <TableCell>{m.tokens.toLocaleString()}</TableCell>
                    <TableCell className="text-[var(--text-secondary)]">
                      {m.errors}
                    </TableCell>
                    <TableCell className="pr-0 text-right font-mono text-[12px]">
                      ${m.estimated_cost.toFixed(4)}
                    </TableCell>
                  </TableRow>
                ))}
                {(usage?.by_model || []).length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={5}
                      className="py-6 text-center text-[var(--text-secondary)]"
                    >
                      No model usage recorded in this window.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </>
      ) : (
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mb-3">
              <h2 className="text-[18px] font-semibold text-[var(--text)]">
                Upstream Provider Key Quotas
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Live key health, 429 rate-limit events, and manual token caps.
              </p>
            </div>
            <Table className="text-[13px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-0">Key</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Requests</TableHead>
                  <TableHead>Tokens / Cap</TableHead>
                  <TableHead className="pr-0 text-right">429 Events</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="pl-0 font-medium">
                      {k.label}{" "}
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                        ({k.key_hint})
                      </span>
                    </TableCell>
                    <TableCell className="text-[var(--text-secondary)]">
                      {provMap[k.provider_id] || k.provider_id}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={k.status} />
                    </TableCell>
                    <TableCell className="text-[var(--text-secondary)]">
                      {k.successful_requests}/{k.total_requests}
                    </TableCell>
                    <TableCell className="font-mono text-[12px]">
                      {k.estimated_tokens.toLocaleString()}
                      {k.manual_quota_limit
                        ? ` / ${k.manual_quota_limit.toLocaleString()}`
                        : " / ∞"}
                    </TableCell>
                    <TableCell className="pr-0 text-right font-medium">
                      {k.rate_limit_events}
                    </TableCell>
                  </TableRow>
                ))}
                {keys.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={6}
                      className="py-6 text-center text-[var(--text-secondary)]"
                    >
                      No upstream keys configured.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>

          <Card className="p-5">
            <div className="mb-3">
              <h2 className="text-[18px] font-semibold text-[var(--text)]">
                Application Rate Limits
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Per-application RPM, RPD, TPD, and concurrency limits.
              </p>
            </div>
            <Table className="text-[13px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-0">Application</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>RPM</TableHead>
                  <TableHead>RPD</TableHead>
                  <TableHead>TPD</TableHead>
                  <TableHead className="pr-0 text-right">Concurrency</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apps.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="pl-0 font-medium">{a.name}</TableCell>
                    <TableCell>
                      <StatusBadge status={a.is_active ? "active" : "disabled"} />
                    </TableCell>
                    <TableCell className="font-mono text-[12px]">
                      {a.rpm_limit ?? "Unlimited"}
                    </TableCell>
                    <TableCell className="font-mono text-[12px]">
                      {a.rpd_limit ?? "Unlimited"}
                    </TableCell>
                    <TableCell className="font-mono text-[12px]">
                      {a.tpd_limit ? a.tpd_limit.toLocaleString() : "Unlimited"}
                    </TableCell>
                    <TableCell className="pr-0 text-right font-mono text-[12px]">
                      {a.max_concurrent ?? "Unlimited"}
                    </TableCell>
                  </TableRow>
                ))}
                {apps.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={6}
                      className="py-6 text-center text-[var(--text-secondary)]"
                    >
                      No applications registered.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}
    </div>
  );
}

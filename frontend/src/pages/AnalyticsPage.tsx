import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { apiRequest } from "../api/client";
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
import { useToast } from "../context/ToastContext";

interface BreakdownItem {
  id: string;
  label: string;
  requests: number;
  tokens: number;
  errors: number;
  estimated_cost: number;
}

interface UsageData {
  timeseries: {
    bucket: string;
    requests: number;
    tokens: number;
    errors: number;
    avg_latency_ms: number;
  }[];
  by_provider: BreakdownItem[];
  by_application: BreakdownItem[];
  by_model: BreakdownItem[];
  by_key: BreakdownItem[];
}

const TOKENS_CHART_CONFIG = {
  tokens: {
    label: "Tokens",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

export function AnalyticsPage() {
  const { pushToast } = useToast();
  const [days, setDays] = useState(7);
  const [appFilter, setAppFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [apps, setApps] = useState<{ id: string; name: string }[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<UsageData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest<{ id: string; name: string }[]>("/api/admin/applications"),
      apiRequest<{ id: string; name: string }[]>("/api/admin/providers"),
    ])
      .then(([a, p]) => {
        setApps(a);
        setProviders(p);
      })
      .catch((err: any) =>
        pushToast(err.message || "Failed to load filter options", "error")
      );
  }, [pushToast]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ days: String(days) });
    if (appFilter) params.set("application_id", appFilter);
    if (providerFilter) params.set("provider_id", providerFilter);
    if (statusFilter) params.set("status", statusFilter);
    apiRequest<UsageData>(`/api/admin/analytics/usage?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: any) => {
        if (!cancelled) pushToast(err.message || "Failed to load analytics", "error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appFilter, days, providerFilter, pushToast, statusFilter]);

  const series = data?.timeseries || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usage Analytics"
        subtitle="Token consumption, request volume, and breakdown by dimension."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select
              value={appFilter}
              onChange={(e) => setAppFilter(e.target.value)}
              className="w-auto min-w-[150px]"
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
              className="w-auto min-w-[140px]"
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
              className="w-auto min-w-[130px]"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="error">Error</option>
              <option value="rate_limited">Rate Limited</option>
            </Select>
            <Select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="w-auto min-w-[130px]"
            >
              <option value={1}>Last 24 hours</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </Select>
          </div>
        }
      />

      <Card className="p-5">
        <div className="mb-4">
          <h2 className="text-[18px] font-semibold text-[var(--text)]">
            Tokens Over Time
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Total tokens processed per time bucket
          </p>
        </div>
        {loading ? (
          <div className="flex h-64 items-center justify-center text-[14px] text-[var(--text-secondary)]">
            Loading analytics...
          </div>
        ) : series.length === 0 ? (
          <EmptyState
            title="No usage data for this filter"
            description="Adjust the filters above or send traffic through the gateway."
          />
        ) : (
          <ChartContainer config={TOKENS_CHART_CONFIG} className="h-64">
            <BarChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--separator)" />
              <XAxis
                dataKey="bucket"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
              />
              <YAxis tickLine={false} axisLine={false} width={48} />
              <ChartTooltip
                cursor={{ fill: "var(--surface)", opacity: 0.6 }}
                content={<ChartTooltipContent indicator="dot" />}
              />
              <Bar
                dataKey="tokens"
                fill="var(--color-tokens)"
                radius={[6, 6, 0, 0]}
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
          <Card key={section.title} className="p-5">
            <h3 className="mb-3 text-[16px] font-semibold text-[var(--text)]">
              {section.title}
            </h3>
            <div className="divide-y divide-[var(--separator)] text-[13px]">
              {section.items.length === 0 ? (
                <div className="py-2 text-[var(--text-tertiary)]">No data</div>
              ) : (
                section.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="truncate font-medium text-[var(--text)]">
                      {item.label}
                    </span>
                    <span className="shrink-0 text-[var(--text-secondary)]">
                      {item.requests} reqs · {item.tokens.toLocaleString()} tok ·{" "}
                      {item.errors} err
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

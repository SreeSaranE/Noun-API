import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest } from "../api/client";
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

export function OverviewPage() {
  const { pushToast } = useToast();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [series, setSeries] = useState<TimeSeriesPoint[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [ov, usage] = await Promise.all([
          apiRequest<OverviewStats>("/api/admin/analytics/overview"),
          apiRequest<{ timeseries: TimeSeriesPoint[] }>("/api/admin/analytics/usage?days=7"),
        ]);
        setStats(ov);
        setSeries(usage.timeseries);
      } catch (err: any) {
        pushToast(err.message || "Failed to load overview", "error");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [pushToast]);

  if (loading) {
    return <div className="text-sm text-slate-400">Loading overview...</div>;
  }

  const cards = [
    { label: "Total Requests", value: stats?.total_requests.toLocaleString() ?? "0" },
    { label: "Successful", value: stats?.successful_requests.toLocaleString() ?? "0" },
    { label: "Failed", value: stats?.failed_requests.toLocaleString() ?? "0" },
    { label: "Total Tokens", value: stats?.total_tokens.toLocaleString() ?? "0" },
    { label: "Estimated Cost", value: `$${(stats?.estimated_cost ?? 0).toFixed(4)}` },
    { label: "Avg Latency", value: `${stats?.avg_latency_ms ?? 0} ms` },
    { label: "Active Apps", value: String(stats?.active_applications ?? 0) },
    { label: "Active Providers / Keys", value: `${stats?.active_providers ?? 0} / ${stats?.active_keys ?? 0}` },
    { label: "Rate Limit Events", value: String(stats?.rate_limit_events ?? 0) },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Overview</h1>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{c.label}</div>
            <div className="mt-1 text-2xl font-bold">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-4 text-base font-semibold">Requests & Tokens (Last 7 Days)</h2>
        {series.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            No traffic recorded yet. Send requests through <code>/v1/chat/completions</code>.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="bucket" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "8px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="requests"
                  stroke="#6366f1"
                  fill="#6366f1"
                  fillOpacity={0.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

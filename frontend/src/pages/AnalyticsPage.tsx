import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest } from "../api/client";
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
  timeseries: { bucket: string; requests: number; tokens: number; errors: number; avg_latency_ms: number }[];
  by_provider: BreakdownItem[];
  by_application: BreakdownItem[];
  by_model: BreakdownItem[];
  by_key: BreakdownItem[];
}

export function AnalyticsPage() {
  const { pushToast } = useToast();
  const [days, setDays] = useState(7);
  const [appFilter, setAppFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [apps, setApps] = useState<{ id: string; name: string }[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<UsageData | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ id: string; name: string }[]>("/api/admin/applications"),
      apiRequest<{ id: string; name: string }[]>("/api/admin/providers"),
    ])
      .then(([a, p]) => {
        setApps(a);
        setProviders(p);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ days: String(days) });
    if (appFilter) params.set("application_id", appFilter);
    if (providerFilter) params.set("provider_id", providerFilter);
    if (statusFilter) params.set("status", statusFilter);
    apiRequest<UsageData>(`/api/admin/analytics/usage?${params.toString()}`)
      .then(setData)
      .catch((err) => pushToast(err.message, "error"));
  }, [appFilter, days, providerFilter, pushToast, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Usage Analytics</h1>
        <div className="flex flex-wrap gap-2">
          <select
            value={appFilter}
            onChange={(e) => setAppFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value="">All Applications</option>
            {apps.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value="">All Providers</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="success">Success</option>
            <option value="error">Error</option>
            <option value="rate_limited">Rate Limited</option>
          </select>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-4 text-base font-semibold">Tokens Over Time</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.timeseries || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis dataKey="bucket" stroke="#94a3b8" fontSize={12} />
              <YAxis stroke="#94a3b8" fontSize={12} />
              <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155" }} />
              <Bar dataKey="tokens" fill="#10b981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[
          { title: "By Provider", items: data?.by_provider || [] },
          { title: "By Application", items: data?.by_application || [] },
          { title: "By Model", items: data?.by_model || [] },
          { title: "By API Key", items: data?.by_key || [] },
        ].map((section) => (
          <div
            key={section.title}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="mb-3 text-sm font-semibold">{section.title}</h3>
            <div className="space-y-2 text-xs">
              {section.items.length === 0 ? (
                <div className="text-slate-500">No data</div>
              ) : (
                section.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between">
                    <span className="truncate font-medium">{item.label}</span>
                    <span className="text-slate-400">
                      {item.requests} reqs · {item.tokens.toLocaleString()} tok · {item.errors} err
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

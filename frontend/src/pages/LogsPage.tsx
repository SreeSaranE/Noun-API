import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";

interface LogItem {
  id: string;
  application_name: string | null;
  provider_name: string | null;
  provider_key_label: string | null;
  model_requested: string;
  status: string;
  http_status: number;
  latency_ms: number;
  total_tokens: number;
  retry_count: number;
  failover_occurred: boolean;
  created_at: string;
}

interface LogDetail extends LogItem {
  error_type: string | null;
  error_message: string | null;
  attempts: {
    id: string;
    attempt_number: number;
    provider_name: string | null;
    provider_key_label: string | null;
    http_status: number | null;
    error_type: string | null;
    error_detail: string | null;
    latency_ms: number;
  }[];
}

export function LogsPage() {
  const { pushToast } = useToast();
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [detail, setDetail] = useState<LogDetail | null>(null);
  const pageSize = 50;

  useEffect(() => {
    const timer = setTimeout(() => {
      setOffset(0);
      setSearch(searchInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(offset),
      });
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiRequest<{ total: number; items: LogItem[] }>(
        `/api/admin/logs?${params.toString()}`
      );
      setLogs(res.items);
      setTotal(res.total);
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }, [offset, pushToast, search, statusFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  async function openDetail(id: string) {
    try {
      const res = await apiRequest<LogDetail>(`/api/admin/logs/${id}`);
      setDetail(res);
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Request Logs ({total})</h1>
        <div className="flex gap-2">
          <input
            placeholder="Search model or ID..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setOffset(0);
              setStatusFilter(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="success">Success</option>
            <option value="error">Error</option>
            <option value="rate_limited">Rate Limited</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="p-3">Time</th>
              <th className="p-3">Application</th>
              <th className="p-3">Provider / Key</th>
              <th className="p-3">Model</th>
              <th className="p-3">Status</th>
              <th className="p-3">Latency</th>
              <th className="p-3">Tokens</th>
              <th className="p-3">Failover</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {logs.map((l) => (
              <tr
                key={l.id}
                onClick={() => openDetail(l.id)}
                className="cursor-pointer hover:bg-slate-800/40"
              >
                <td className="p-3 text-slate-400">
                  {new Date(l.created_at).toLocaleString()}
                </td>
                <td className="p-3">{l.application_name || "—"}</td>
                <td className="p-3">
                  {l.provider_name || "—"} / {l.provider_key_label || "—"}
                </td>
                <td className="p-3 font-mono">{l.model_requested}</td>
                <td className="p-3">
                  <StatusBadge status={l.status} />
                </td>
                <td className="p-3">{l.latency_ms} ms</td>
                <td className="p-3">{l.total_tokens}</td>
                <td className="p-3">{l.failover_occurred ? `Yes (${l.retry_count})` : "No"}</td>
              </tr>
            ))}
            {logs.length === 0 && (
              <tr>
                <td colSpan={8} className="p-6 text-center text-slate-500">
                  No request logs found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            Showing {offset + 1}–{Math.min(offset + pageSize, total)} of {total}
          </span>
          <div className="flex gap-2">
            <button
              disabled={offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - pageSize))}
              className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 hover:bg-slate-800"
            >
              Previous
            </button>
            <button
              disabled={offset + pageSize >= total}
              onClick={() => setOffset((prev) => prev + pageSize)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 hover:bg-slate-800"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Request {detail.id}</h3>
              <button onClick={() => setDetail(null)} className="text-sm text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            <div className="mt-4 space-y-2 text-xs text-slate-300">
              <div>Status: <StatusBadge status={detail.status} /> ({detail.http_status})</div>
              <div>Model: <code>{detail.model_requested}</code></div>
              {detail.error_message && <div className="text-rose-400">Error: {detail.error_message}</div>}
            </div>
            <h4 className="mt-5 text-sm font-semibold">Attempt History</h4>
            <div className="mt-2 space-y-2">
              {detail.attempts.map((a) => (
                <div key={a.id} className="rounded-lg bg-slate-950 p-3 text-xs">
                  <div>
                    Attempt #{a.attempt_number}: {a.provider_name} ({a.provider_key_label}) — HTTP{" "}
                    {a.http_status} · {a.latency_ms} ms
                  </div>
                  {a.error_detail && <div className="mt-1 text-rose-400">{a.error_detail}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

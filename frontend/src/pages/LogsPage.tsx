import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input, Select } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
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
  request_payload: Record<string, unknown> | null;
  response_payload: Record<string, unknown> | null;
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

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      limit: String(pageSize),
      offset: String(offset),
    });
    if (search) params.set("search", search);
    if (statusFilter) params.set("status", statusFilter);
    apiRequest<{ total: number; items: LogItem[] }>(`/api/admin/logs?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setLogs(res.items);
        setTotal(res.total);
      })
      .catch((err: any) => {
        if (!cancelled) pushToast(err.message || "Failed to load logs", "error");
      });
    return () => {
      cancelled = true;
    };
  }, [offset, pushToast, search, statusFilter]);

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
      <PageHeader
        title={`Request Logs (${total})`}
        subtitle="Inspect gateway requests, token usage, and retry attempt traces."
        actions={
          <div className="flex flex-nowrap items-center gap-2">
            <Input
              placeholder="Search model or ID..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-48 sm:w-56"
            />
            <Select
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value);
              }}
              className="w-36 shrink-0 sm:w-40"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="error">Error</option>
              <option value="rate_limited">Rate Limited</option>
            </Select>
          </div>
        }
      />

      <Card>
        <Table className="text-[13px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Time</TableHead>
              <TableHead>Application</TableHead>
              <TableHead>Provider / Key</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Latency</TableHead>
              <TableHead>Tokens</TableHead>
              <TableHead>Failover</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.map((l) => (
              <TableRow
                key={l.id}
                onClick={() => openDetail(l.id)}
                className="cursor-pointer"
              >
                <TableCell className="text-[var(--text-secondary)]">
                  {new Date(l.created_at).toLocaleString()}
                </TableCell>
                <TableCell>{l.application_name || "—"}</TableCell>
                <TableCell className="text-[var(--text-secondary)]">
                  {l.provider_name || "—"} / {l.provider_key_label || "—"}
                </TableCell>
                <TableCell className="font-mono text-[12px]">
                  {l.model_requested}
                </TableCell>
                <TableCell>
                  <StatusBadge status={l.status} />
                </TableCell>
                <TableCell className="text-[var(--text-secondary)]">{l.latency_ms} ms</TableCell>
                <TableCell className="text-[var(--text-secondary)]">{l.total_tokens}</TableCell>
                <TableCell className="text-[var(--text-secondary)]">
                  {l.failover_occurred ? `Yes (${l.retry_count})` : "No"}
                </TableCell>
              </TableRow>
            ))}
            {logs.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={8}
                  className="p-8 text-center text-[var(--text-secondary)]"
                >
                  No request logs found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {total > 0 && (
        <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)]">
          <span>
            Showing {offset + 1}–{Math.min(offset + pageSize, total)} of {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - pageSize))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={offset + pageSize >= total}
              onClick={() => setOffset((prev) => prev + pageSize)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={`Request ${detail?.id ?? ""}`}
        maxWidth="max-w-2xl"
      >
        {detail && (
          <div>
            <div className="space-y-2 text-[13px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-2">
                <span>Status:</span>
                <StatusBadge status={detail.status} />
                <span>({detail.http_status})</span>
              </div>
              <div>
                Model: <code className="text-[var(--text)]">{detail.model_requested}</code>
              </div>
              {detail.error_message && (
                <div className="text-[var(--danger)]">Error: {detail.error_message}</div>
              )}
            </div>
            <h4 className="mt-5 text-[15px] font-semibold text-[var(--text)]">
              Attempt History
            </h4>
            <div className="mt-2 space-y-2">
              {detail.attempts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-3 text-[13px]"
                >
                  <div className="text-[var(--text)]">
                    Attempt #{a.attempt_number}: {a.provider_name ?? "—"} (
                    {a.provider_key_label ?? "—"}) — HTTP {a.http_status ?? "N/A"} ·{" "}
                    {a.latency_ms} ms
                  </div>
                  {a.error_detail && (
                    <div className="mt-1 text-[var(--danger)]">{a.error_detail}</div>
                  )}
                </div>
              ))}
            </div>
            {detail.request_payload && (
              <div className="mt-5">
                <h4 className="mb-2 text-[15px] font-semibold text-[var(--text)]">
                  Request Payload
                </h4>
                <pre className="max-h-60 overflow-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-3 font-mono text-[12px] text-[var(--text)]">
                  {JSON.stringify(detail.request_payload, null, 2)}
                </pre>
              </div>
            )}
            {detail.response_payload && (
              <div className="mt-5">
                <h4 className="mb-2 text-[15px] font-semibold text-[var(--text)]">
                  Response Payload
                </h4>
                <pre className="max-h-60 overflow-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)] p-3 font-mono text-[12px] text-[var(--text)]">
                  {JSON.stringify(detail.response_payload, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

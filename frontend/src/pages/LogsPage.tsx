import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, X } from "lucide-react";
import { ApiError, apiRequest } from "../api/client";
import type { RequestLogItem } from "../api/types";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { useToast } from "../context/ToastContext";
import { formatCompact } from "../utils/format";
import { getErrorMessage } from "../utils/validation";

const PAGE_SIZE = 50;

type StatusFilter = "" | "success" | "error" | "rate_limited";

export function LogsPage() {
  const { pushToast } = useToast();
  const [logs, setLogs] = useState<RequestLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");

  const requestIdRef = useRef(0);
  const isFirstSearchEffectRef = useRef(true);

  useEffect(() => {
    if (isFirstSearchEffectRef.current) {
      isFirstSearchEffectRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setOffset(0);
      setSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    const currentId = ++requestIdRef.current;
    setLoading(true);
    setLoadError(null);

    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(offset),
    });
    if (search) params.set("search", search);
    if (statusFilter) params.set("status", statusFilter);

    apiRequest<{ total: number; items: RequestLogItem[] }>(
      `/api/admin/logs?${params.toString()}`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (currentId !== requestIdRef.current) return;
        setLogs(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.isAborted) return;
        if (currentId !== requestIdRef.current) return;
        const message = getErrorMessage(err, "Failed to load logs");
        setLoadError(message);
        pushToast(message, "error");
      })
      .finally(() => {
        if (currentId === requestIdRef.current) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [offset, pushToast, reloadNonce, search, statusFilter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Logs"
        actions={
          <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)] tabular-nums">
            {formatCompact(total)} total
          </span>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1 max-w-md">
          <Input
            placeholder="Search model or ID..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            rightSlot={
              searchInput ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchInput("")}
                  className="rounded p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <Search className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              )
            }
          />
        </div>

        <SegmentedControl<StatusFilter>
          ariaLabel="Filter logs by status"
          value={statusFilter}
          onChange={(next) => {
            setOffset(0);
            setStatusFilter(next);
          }}
          options={[
            { value: "", label: "All" },
            { value: "success", label: "Success" },
            { value: "error", label: "Error" },
            { value: "rate_limited", label: "429" },
          ]}
        />
      </div>

      {loadError && (
        <SectionError
          message={loadError}
          onRetry={() => setReloadNonce((n) => n + 1)}
        />
      )}

      {loading && logs.length === 0 ? (
        <SkeletonListCard rows={6} />
      ) : loadError && logs.length === 0 ? null : logs.length === 0 ? (
        <EmptyState
          title="No matching logs"
          description="Adjust your search query or status filter, or send traffic through the gateway."
        />
      ) : (
        <div
          className={`space-y-2.5 ${
            loading ? "opacity-70 transition-opacity" : ""
          }`}
        >
          {logs.map((l) => (
            <Link
              key={l.id}
              to={`/logs/${l.id}`}
              className="block rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <Card
                variant="surface"
                className="space-y-1.5 p-3.5 transition hover:opacity-90"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusDot status={l.status} />
                    <span className="truncate font-mono text-[14px] font-semibold text-[var(--text)]">
                      {l.model_requested}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {l.latency_ms}ms
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
                  </div>
                </div>

                <div className="ml-4 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="truncate text-[var(--text-secondary)]">
                    {l.application_name || "Unknown app"} ·{" "}
                    {l.provider_name || "No provider"}
                    {l.provider_key_label ? ` (${l.provider_key_label})` : ""}
                  </span>
                  <span className="shrink-0 text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                    {formatCompact(l.total_tokens)} tok
                  </span>
                </div>

                <div className="ml-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text-tertiary)]">
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                  <div className="flex items-center gap-2">
                    {l.http_status >= 400 && (
                      <span
                        className="font-mono font-semibold"
                        style={{
                          color:
                            l.http_status === 429
                              ? "var(--warning)"
                              : "var(--danger)",
                        }}
                      >
                        HTTP {l.http_status}
                      </span>
                    )}
                    {l.failover_occurred && (
                      <span className="font-semibold text-[var(--warning)]">
                        Failover ({l.retry_count})
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {total > 0 && (
        <div className="flex items-center justify-between pt-1 text-[13px] text-[var(--text-secondary)]">
          <span className="tabular-nums">
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of{" "}
            {total.toLocaleString()}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

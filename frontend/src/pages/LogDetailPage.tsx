import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import { ApiError, apiRequest } from "../api/client";
import type { RequestLogDetail } from "../api/types";
import { StatusBadge } from "../components/StatusBadge";
import { ActionPill } from "../components/ui/ActionPill";
import { BentoTile } from "../components/ui/BentoTile";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { KvCard, type KvRow } from "../components/ui/KvCard";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { useToast } from "../context/ToastContext";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { formatPayloadForDisplay } from "../utils/format";
import { getErrorMessage } from "../utils/validation";

const PAYLOAD_PREVIEW_LIMIT = 10_240;

export function LogDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [detail, setDetail] = useState<RequestLogDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [payloadTab, setPayloadTab] = useState<"request" | "response">(
    "request"
  );
  const [expandPayload, setExpandPayload] = useState(false);
  const { copiedKey: copiedField, copy } = useCopyToClipboard<"id" | "payload">();
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setLoading(true);
    setLoadError(null);
    setDetail(null);
    setExpandPayload(false);
    try {
      const res = await apiRequest<RequestLogDetail>(
        `/api/admin/logs/${encodeURIComponent(id)}`,
        {
          signal: controller.signal,
        }
      );
      if (reqId !== reqIdRef.current) return;
      setDetail(res);
      setPayloadTab(res.request_payload ? "request" : "response");
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (reqId !== reqIdRef.current) return;
      const message = getErrorMessage(err, "Failed to load log detail");
      setLoadError(message);
      pushToast(message, "error");
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [id, pushToast]);

  useEffect(() => {
    loadDetail();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadDetail]);

  const copyText = useCallback(
    async (text: string, field: "id" | "payload") => {
      const ok = await copy(text, field);
      if (!ok) {
        pushToast("Failed to copy to clipboard", "error");
      }
    },
    [copy, pushToast]
  );

  const activePayloadObj = useMemo(() => {
    if (!detail) return null;
    if (payloadTab === "request") {
      return detail.request_payload || detail.response_payload;
    }
    return detail.response_payload || detail.request_payload;
  }, [detail, payloadTab]);

  const formattedPayload = useMemo(() => {
    if (!activePayloadObj) return "";
    return formatPayloadForDisplay(activePayloadObj);
  }, [activePayloadObj]);

  const isTruncated =
    formattedPayload.length > PAYLOAD_PREVIEW_LIMIT && !expandPayload;
  const displayedPayload = isTruncated
    ? `${formattedPayload.slice(0, PAYLOAD_PREVIEW_LIMIT)}\n... [truncated]`
    : formattedPayload;

  if (loading) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader title="Log Detail" size="detail" backTo="/logs" backLabel="Logs" />
        <SkeletonListCard rows={4} />
      </div>
    );
  }

  if (loadError && !detail) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader title="Log Detail" size="detail" backTo="/logs" backLabel="Logs" />
        <SectionError message={loadError} onRetry={loadDetail} />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader title="Log not found" size="detail" backTo="/logs" backLabel="Logs" />
        <EmptyState
          title="Request log not found"
          description="This log entry may no longer exist."
          action={
            <Button onClick={() => navigate("/logs", { replace: true })}>
              Back to Logs
            </Button>
          }
        />
      </div>
    );
  }

  const subtitleParts = [new Date(detail.created_at).toLocaleString()];
  if (detail.model_resolved && detail.model_resolved !== detail.model_requested) {
    subtitleParts.push(detail.model_resolved);
  }

  const detailRows: KvRow[] = [
    { label: "Application", value: detail.application_name || "—" },
    { label: "Provider", value: detail.provider_name || "—" },
    { label: "Upstream key", value: detail.provider_key_label || "—" },
  ];
  if (detail.estimated_cost !== null) {
    detailRows.push({
      label: "Est. cost",
      value: (
        <span className="font-mono text-[13px]">
          ${detail.estimated_cost.toFixed(6)}
        </span>
      ),
    });
  }
  detailRows.push({
    label: "Request ID",
    value: (
      <span className="inline-flex items-center gap-2">
        <code className="select-all font-mono text-[12px]">{detail.id}</code>
        <button
          type="button"
          onClick={() => copyText(detail.id, "id")}
          aria-label="Copy request ID"
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text)] cursor-pointer"
        >
          {copiedField === "id" ? (
            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </span>
    ),
  });

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={detail.model_requested}
        subtitle={subtitleParts.join(" · ")}
        size="detail"
        backTo="/logs"
        backLabel="Logs"
        actions={<StatusBadge status={detail.status} />}
      />

      <div className="grid grid-cols-2 gap-3">
        <BentoTile
          label="Latency"
          value={`${detail.latency_ms}ms`}
          caption={`HTTP ${detail.http_status}${detail.is_streaming ? " · Stream" : ""}`}
        />
        <BentoTile
          label="Tokens"
          value={detail.total_tokens.toLocaleString()}
          caption={`${detail.input_tokens.toLocaleString()} in / ${detail.output_tokens.toLocaleString()} out`}
        />
      </div>

      {(detail.error_type || detail.error_message) && (
        <Card
          variant="bordered"
          className="border-[var(--danger)] p-4 text-[13px]"
        >
          {detail.error_type && (
            <div className="font-semibold text-[var(--danger)]">
              {detail.error_type}
            </div>
          )}
          {detail.error_message && (
            <div className="mt-1 select-text break-words text-[var(--text)]">
              {detail.error_message}
            </div>
          )}
        </Card>
      )}

      <KvCard title="Details" rows={detailRows} />

      <div className="space-y-2.5">
        <BlockLabel>Attempt History ({detail.attempts.length})</BlockLabel>
        {detail.attempts.length === 0 ? (
          <Card variant="surface" className="p-4 text-[13px] text-[var(--text-secondary)]">
            No attempt trace recorded.
          </Card>
        ) : (
          <Card
            variant="surface"
            className="divide-y divide-[var(--separator)] px-4"
          >
            {detail.attempts.map((a) => (
              <div key={a.id} className="space-y-1 py-3.5 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text)]">
                    #{a.attempt_number} · {a.provider_name ?? "—"}
                  </span>
                  <span className="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                    HTTP {a.http_status ?? "N/A"} · {a.latency_ms}ms
                  </span>
                </div>
                {a.provider_key_label && (
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    Key: {a.provider_key_label}
                  </div>
                )}
                {a.error_detail && (
                  <div className="text-[12px] text-[var(--danger)]">
                    {a.error_detail}
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}
      </div>

      {(detail.request_payload || detail.response_payload) && (
        <Card variant="surface" className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {detail.request_payload && detail.response_payload ? (
              <SegmentedControl<"request" | "response">
                size="sm"
                variant="inverted"
                ariaLabel="Select payload"
                value={payloadTab}
                onChange={(next) => {
                  setPayloadTab(next);
                  setExpandPayload(false);
                }}
                options={[
                  { value: "request", label: "Request" },
                  { value: "response", label: "Response" },
                ]}
              />
            ) : (
              <span className="text-[14px] font-semibold text-[var(--text)]">
                {detail.request_payload ? "Request Payload" : "Response Payload"}
              </span>
            )}

            <ActionPill onClick={() => copyText(formattedPayload, "payload")}>
              {copiedField === "payload" ? "Copied" : "Copy"}
            </ActionPill>
          </div>

          <pre className="max-h-96 overflow-auto rounded-xl bg-[var(--card)] p-3.5 font-mono text-[12px] leading-5 text-[var(--text)]">
            {displayedPayload}
          </pre>

          {isTruncated && (
            <ActionPill tone="accent" onClick={() => setExpandPayload(true)}>
              Expand full payload ({Math.ceil(formattedPayload.length / 1024)} KB)
            </ActionPill>
          )}
        </Card>
      )}
    </div>
  );
}

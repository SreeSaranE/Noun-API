import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { apiRequest } from "../api/client";
import type { ProviderItem, RoutingPolicyItem } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ActionPill } from "../components/ui/ActionPill";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { MultiSelect } from "../components/ui/MultiSelect";
import { PageHeader } from "../components/ui/PageHeader";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { Switch } from "../components/ui/Switch";
import { useToast } from "../context/ToastContext";
import { getErrorMessage, parsePositiveInt } from "../utils/validation";

export function RoutingPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [policies, setPolicies] = useState<RoutingPolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [pattern, setPattern] = useState("");
  const [primaryId, setPrimaryId] = useState("");
  const [fallbackIds, setFallbackIds] = useState<string[]>([]);
  const [maxRetries, setMaxRetries] = useState("3");
  const [timeoutSeconds, setTimeoutSeconds] = useState("60");
  const [retriesError, setRetriesError] = useState("");
  const [timeoutError, setTimeoutError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<RoutingPolicyItem | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async (force = false) => {
      setLoadError(null);
      try {
        const [p, r] = await Promise.all([
          cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
          cachedApiRequest<RoutingPolicyItem[]>("/api/admin/routing", { force }),
        ]);
        setProviders(p);
        setPolicies(r);
        if (p.length > 0) setPrimaryId((prev) => prev || p[0].id);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load routing policies");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    load();
  }, [load]);

  function openCreateModal() {
    setName("");
    setPattern("");
    setFallbackIds([]);
    setMaxRetries("3");
    setTimeoutSeconds("60");
    setRetriesError("");
    setTimeoutError("");
    if (!primaryId && providers.length > 0) {
      setPrimaryId(providers[0].id);
    }
    setCreateOpen(true);
  }

  function handlePrimaryChange(nextPrimary: string) {
    setPrimaryId(nextPrimary);
    setFallbackIds((prev) => prev.filter((id) => id !== nextPrimary));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!primaryId) return;

    const trimmedRetries = maxRetries.trim();
    const parsedRetries =
      trimmedRetries === "" ? 3 : Number.parseInt(trimmedRetries, 10);
    if (
      !/^\d+$/.test(trimmedRetries || "3") ||
      !Number.isSafeInteger(parsedRetries) ||
      parsedRetries < 0 ||
      parsedRetries > 10
    ) {
      setRetriesError("Max retries must be a whole number from 0 to 10");
      return;
    }

    const parsedTimeout = parsePositiveInt(timeoutSeconds, "Timeout", 60);
    if (parsedTimeout.error) {
      setTimeoutError(parsedTimeout.error);
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest<RoutingPolicyItem>("/api/admin/routing", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          model_pattern: pattern.trim(),
          primary_provider_id: primaryId,
          fallback_provider_ids: fallbackIds.length > 0 ? fallbackIds : null,
          max_retries: parsedRetries,
          timeout_seconds: parsedTimeout.value,
        }),
      });
      invalidateApiCache("/api/admin/routing");
      setCreateOpen(false);
      pushToast("Routing policy created", "success");
      await load(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to create routing policy"), "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function togglePolicy(target: RoutingPolicyItem, nextEnabled: boolean) {
    const previous = target.is_enabled;
    setPolicies((prev) =>
      prev.map((p) => (p.id === target.id ? { ...p, is_enabled: nextEnabled } : p))
    );
    try {
      const updated = await apiRequest<RoutingPolicyItem>(
        `/api/admin/routing/${target.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: nextEnabled }),
        }
      );
      invalidateApiCache("/api/admin/routing");
      setPolicies((prev) => prev.map((p) => (p.id === target.id ? updated : p)));
    } catch (err) {
      setPolicies((prev) =>
        prev.map((p) => (p.id === target.id ? { ...p, is_enabled: previous } : p))
      );
      pushToast(getErrorMessage(err, "Failed to update routing policy"), "error");
    }
  }

  async function confirmDeletePolicy() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/routing/${deleteTarget.id}`, {
        method: "DELETE",
      });
      invalidateApiCache("/api/admin/routing");
      pushToast("Policy deleted", "info");
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete policy"), "error");
    } finally {
      setDeleting(false);
    }
  }

  const provMap = useMemo(
    () => new Map(providers.map((p) => [p.id, p.name])),
    [providers]
  );

  const enabledCount = useMemo(
    () => policies.filter((p) => p.is_enabled).length,
    [policies]
  );

  const fallbackOptions = useMemo(
    () =>
      providers
        .filter((p) => p.id !== primaryId)
        .map((p) => ({ value: p.id, label: p.name })),
    [providers, primaryId]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Routing"
        chips={
          !loading && policies.length > 0 ? (
            <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
              {enabledCount}/{policies.length} active
            </span>
          ) : undefined
        }
        actions={
          <Button
            size="sm"
            onClick={openCreateModal}
            disabled={providers.length === 0}
          >
            <Plus className="h-4 w-4" /> New
          </Button>
        }
      />

      {loading ? (
        <SkeletonListCard rows={4} />
      ) : loadError && policies.length === 0 ? (
        <SectionError message={loadError} onRetry={() => load(true)} />
      ) : policies.length === 0 ? (
        <EmptyState
          title="No routing policies"
          description={
            providers.length === 0
              ? "Add a provider first, then define model routing policies."
              : "Create a pattern policy to customize primary/fallback provider routing, retries, and timeouts."
          }
          action={
            providers.length > 0 ? (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" /> Add Policy
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {policies.map((p) => {
            const primaryName =
              provMap.get(p.primary_provider_id) || p.primary_provider_id;
            const fallbackNames = (p.fallback_provider_ids || []).map(
              (id) => provMap.get(id) || id
            );
            return (
              <Card
                key={p.id}
                variant="surface"
                className="flex flex-col justify-between gap-3 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <StatusDot tone={p.is_enabled ? "success" : "neutral"} />
                      <h3 className="truncate text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                        {p.name}
                      </h3>
                    </div>
                    <p className="ml-4 mt-0.5 text-[13px] text-[var(--text-secondary)]">
                      {primaryName}
                      {fallbackNames.length > 0
                        ? ` · fallback: ${fallbackNames.join(", ")}`
                        : ""}
                    </p>
                  </div>
                  <Switch
                    size="sm"
                    checked={p.is_enabled}
                    onChange={(next) => togglePolicy(p, next)}
                    ariaLabel={`Toggle policy ${p.name}`}
                  />
                </div>

                <div className="ml-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[12px] text-[var(--text)]">
                      {p.model_pattern}
                    </code>
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      {p.max_retries} retries · {p.timeout_seconds}s
                    </span>
                  </div>
                  <ActionPill
                    tone="danger"
                    onClick={() => setDeleteTarget(p)}
                  >
                    Delete
                  </ActionPill>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Routing Policy"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <FieldLabel htmlFor="routing-name" className="mb-1.5">
              Policy Name
            </FieldLabel>
            <Input
              id="routing-name"
              required
              placeholder="e.g. Gemini Production"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="routing-pattern" className="mb-1.5">
              Model Pattern
            </FieldLabel>
            <Input
              id="routing-pattern"
              required
              placeholder="e.g. gemini-* or *"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel className="mb-1.5">Primary Provider</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {providers.map((p) => {
                const selected = primaryId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePrimaryChange(p.id)}
                    className={`rounded-xl px-3 py-1.5 text-[13px] font-medium transition cursor-pointer ${
                      selected
                        ? "bg-[var(--text)] text-[var(--card)]"
                        : "bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)]"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="routing-fallbacks" className="mb-1.5">
              Fallback Providers (optional)
            </FieldLabel>
            <MultiSelect
              id="routing-fallbacks"
              options={fallbackOptions}
              selected={fallbackIds}
              onChange={setFallbackIds}
              placeholder="None (no fallback)"
              emptyText="No other providers available"
              ariaLabel="Fallback providers"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="routing-retries" className="mb-1.5">
                Max Retries (0–10)
              </FieldLabel>
              <Input
                id="routing-retries"
                inputMode="numeric"
                value={maxRetries}
                error={retriesError}
                onChange={(e) => {
                  setMaxRetries(e.target.value);
                  if (retriesError) setRetriesError("");
                }}
              />
            </div>
            <div>
              <FieldLabel htmlFor="routing-timeout" className="mb-1.5">
                Timeout (sec)
              </FieldLabel>
              <Input
                id="routing-timeout"
                inputMode="numeric"
                value={timeoutSeconds}
                error={timeoutError}
                onChange={(e) => {
                  setTimeoutSeconds(e.target.value);
                  if (timeoutError) setTimeoutError("");
                }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={submitting}
              disabled={!primaryId || !name.trim() || !pattern.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Routing Policy"
        description={`Delete routing policy "${deleteTarget?.name}"?`}
        loading={deleting}
        onConfirm={confirmDeletePolicy}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

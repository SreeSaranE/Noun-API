import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { ApiError, apiRequest } from "../api/client";
import type { AvailableModelItem, ModelItem, ProviderItem } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ActionPill } from "../components/ui/ActionPill";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input, Select } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { Switch } from "../components/ui/Switch";
import { useToast } from "../context/ToastContext";
import { formatCompact } from "../utils/format";
import { getErrorMessage, parseOptionalPositiveInt } from "../utils/validation";

const MAX_DISCOVERY_ROWS = 50;

export function ModelsPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [providerFilter, setProviderFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ModelItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create modal + Upstream Model Discovery state
  const [createOpen, setCreateOpen] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [upstreamName, setUpstreamName] = useState("");
  const [alias, setAlias] = useState("");
  const [contextLimit, setContextLimit] = useState("");
  const [contextError, setContextError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [availableModels, setAvailableModels] = useState<AvailableModelItem[]>([]);
  const [loadingAvailable, setLoadingAvailable] = useState(false);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const availableCacheRef = useRef<Map<string, AvailableModelItem[]>>(new Map());
  const availableAbortRef = useRef<AbortController | null>(null);
  const availableReqIdRef = useRef(0);

  const load = useCallback(
    async (force = false) => {
      setLoadError(null);
      try {
        const [p, m] = await Promise.all([
          cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
          cachedApiRequest<ModelItem[]>("/api/admin/models", { force }),
        ]);
        setProviders(p);
        setModels(m);
        if (p.length > 0) setProviderId((prev) => prev || p[0].id);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load models");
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

  const fetchAvailableModels = useCallback(
    async (targetProviderId: string, refresh = false) => {
      availableAbortRef.current?.abort();
      const reqId = ++availableReqIdRef.current;

      if (!targetProviderId) {
        setAvailableModels([]);
        setLoadingAvailable(false);
        return;
      }
      if (!refresh) {
        const cached = availableCacheRef.current.get(targetProviderId);
        if (cached) {
          setAvailableModels(cached);
          setAvailableError(null);
          setLoadingAvailable(false);
          return;
        }
      }
      const controller = new AbortController();
      availableAbortRef.current = controller;
      setLoadingAvailable(true);
      setAvailableError(null);
      try {
        const path = `/api/admin/providers/${targetProviderId}/available-models${
          refresh ? "?refresh=true" : ""
        }`;
        const items = await apiRequest<AvailableModelItem[]>(path, {
          signal: controller.signal,
        });
        if (reqId !== availableReqIdRef.current) return;
        availableCacheRef.current.set(targetProviderId, items);
        setAvailableModels(items);
      } catch (err) {
        if (err instanceof ApiError && err.isAborted) return;
        if (reqId !== availableReqIdRef.current) return;
        setAvailableError(
          getErrorMessage(
            err,
            "Could not fetch upstream models. You can enter a model ID manually."
          )
        );
        setAvailableModels([]);
      } finally {
        if (reqId === availableReqIdRef.current) {
          setLoadingAvailable(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (createOpen && providerId) {
      fetchAvailableModels(providerId, false);
    }
    return () => {
      availableAbortRef.current?.abort();
    };
  }, [createOpen, providerId, fetchAvailableModels]);

  function openCreateModal() {
    setUpstreamName("");
    setAlias("");
    setContextLimit("");
    setContextError("");
    setDiscoveryQuery("");
    if (!providerId && providers.length > 0) {
      setProviderId(providers[0].id);
    }
    setCreateOpen(true);
  }

  function selectDiscoveredModel(item: AvailableModelItem) {
    setUpstreamName(item.id);
    if (item.context_limit) {
      setContextLimit(String(item.context_limit));
      setContextError("");
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const cleanedUpstream = upstreamName.trim();
    if (!providerId || !cleanedUpstream) return;

    const parsedCtx = parseOptionalPositiveInt(contextLimit, "Context limit");
    if (parsedCtx.error) {
      setContextError(parsedCtx.error);
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest<ModelItem>("/api/admin/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: providerId,
          upstream_name: cleanedUpstream,
          alias: alias.trim() || null,
          context_limit: parsedCtx.value,
        }),
      });
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/analytics");
      setCreateOpen(false);
      pushToast("Model registered", "success");
      await load(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to register model"), "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleModel(target: ModelItem, nextEnabled: boolean) {
    const previous = target.is_enabled;
    setModels((prev) =>
      prev.map((m) => (m.id === target.id ? { ...m, is_enabled: nextEnabled } : m))
    );
    try {
      const updated = await apiRequest<ModelItem>(`/api/admin/models/${target.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: nextEnabled }),
      });
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/analytics");
      setModels((prev) => prev.map((m) => (m.id === target.id ? updated : m)));
    } catch (err) {
      setModels((prev) =>
        prev.map((m) => (m.id === target.id ? { ...m, is_enabled: previous } : m))
      );
      pushToast(getErrorMessage(err, "Failed to update model"), "error");
    }
  }

  async function confirmDeleteModel() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/models/${deleteTarget.id}`, { method: "DELETE" });
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Model deleted", "info");
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete model"), "error");
    } finally {
      setDeleting(false);
    }
  }

  const provMap = useMemo(
    () => new Map(providers.map((p) => [p.id, p.name])),
    [providers]
  );

  const enabledCount = useMemo(
    () => models.filter((m) => m.is_enabled).length,
    [models]
  );
  const hasMixedStatus = enabledCount > 0 && enabledCount < models.length;

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return models.filter((m) => {
      if (statusFilter === "enabled" && !m.is_enabled) return false;
      if (statusFilter === "disabled" && m.is_enabled) return false;
      if (providerFilter && m.provider_id !== providerFilter) return false;
      if (q) {
        const provName = (provMap.get(m.provider_id) ?? "").toLowerCase();
        return (
          m.upstream_name.toLowerCase().includes(q) ||
          (m.alias?.toLowerCase().includes(q) ?? false) ||
          provName.includes(q)
        );
      }
      return true;
    });
  }, [models, statusFilter, providerFilter, searchQuery, provMap]);

  const filteredDiscovery = useMemo(() => {
    const q = discoveryQuery.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        (item.display_name?.toLowerCase().includes(q) ?? false)
    );
  }, [availableModels, discoveryQuery]);

  const visibleDiscovery = filteredDiscovery.slice(0, MAX_DISCOVERY_ROWS);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Models"
        chips={
          !loading && models.length > 0 ? (
            <>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {enabledCount}/{models.length} enabled
              </span>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {providers.length} {providers.length === 1 ? "provider" : "providers"}
              </span>
            </>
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

      {!loading && !loadError && models.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[220px] flex-1 max-w-sm">
            <Input
              placeholder="Search model or alias..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              rightSlot={
                searchQuery ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery("")}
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

          {providers.length > 1 && (
            <Select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-48"
              aria-label="Filter by provider"
            >
              <option value="">All Providers</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}

          {hasMixedStatus && (
            <SegmentedControl
              ariaLabel="Filter models by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All", count: models.length },
                { value: "enabled", label: "Enabled", count: enabledCount },
                {
                  value: "disabled",
                  label: "Disabled",
                  count: models.length - enabledCount,
                },
              ]}
            />
          )}
        </div>
      )}

      {loading ? (
        <SkeletonListCard rows={4} />
      ) : loadError && models.length === 0 ? (
        <SectionError message={loadError} onRetry={() => load(true)} />
      ) : models.length === 0 ? (
        <EmptyState
          title="No models registered yet"
          description={
            providers.length === 0
              ? "Add a provider first, then register upstream models here."
              : "Discover models from your configured providers or register a custom upstream model ID."
          }
          action={
            providers.length > 0 ? (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" /> Register Model
              </Button>
            ) : undefined
          }
        />
      ) : filteredModels.length === 0 ? (
        <EmptyState
          title="No matching models"
          description="Try clearing your search or status filter."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredModels.map((m) => {
            const provName = provMap.get(m.provider_id) || m.provider_id;
            return (
              <Card
                key={m.id}
                variant="surface"
                className="flex flex-col justify-between gap-3 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <StatusDot tone={m.is_enabled ? "success" : "neutral"} />
                      <h3 className="truncate font-mono text-[15px] font-semibold text-[var(--text)]">
                        {m.alias || m.upstream_name}
                      </h3>
                    </div>
                    <p className="ml-4 mt-0.5 truncate text-[13px] text-[var(--text-secondary)]">
                      {provName}
                      {m.alias ? ` · ${m.upstream_name}` : ""}
                    </p>
                  </div>
                  <Switch
                    size="sm"
                    checked={m.is_enabled}
                    onChange={(next) => toggleModel(m, next)}
                    ariaLabel={`Toggle ${m.alias || m.upstream_name}`}
                  />
                </div>

                <div className="ml-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.supports_streaming && (
                      <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        Stream
                      </span>
                    )}
                    {m.supports_multimodal && (
                      <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        Vision
                      </span>
                    )}
                    {m.context_limit && (
                      <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                        {formatCompact(m.context_limit)} ctx
                      </span>
                    )}
                  </div>
                  <ActionPill
                    tone="danger"
                    onClick={() => setDeleteTarget(m)}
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
        title="Register Model"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <FieldLabel className="mb-1.5">Provider</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {providers.map((p) => {
                const selected = providerId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setProviderId(p.id);
                      setDiscoveryQuery("");
                    }}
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

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="model-discovery-search">
                Discover Upstream Models
              </FieldLabel>
              <Button
                variant="ghost"
                size="sm"
                loading={loadingAvailable}
                onClick={() => fetchAvailableModels(providerId, true)}
                disabled={!providerId}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh list
              </Button>
            </div>

            <Input
              id="model-discovery-search"
              placeholder="Search discovered models..."
              value={discoveryQuery}
              onChange={(e) => setDiscoveryQuery(e.target.value)}
              rightSlot={
                discoveryQuery ? (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setDiscoveryQuery("")}
                    className="rounded p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <Search className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                )
              }
            />

            <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--separator)] bg-[var(--surface)]">
              {loadingAvailable ? (
                <div className="p-4 text-center text-[13px] text-[var(--text-secondary)]">
                  Fetching upstream catalog...
                </div>
              ) : availableError ? (
                <div className="p-3 text-[12px] text-[var(--text-secondary)]">
                  {availableError}
                </div>
              ) : visibleDiscovery.length === 0 ? (
                <div className="p-3 text-center text-[12px] text-[var(--text-secondary)]">
                  {discoveryQuery.trim() ? (
                    <button
                      type="button"
                      onClick={() => setUpstreamName(discoveryQuery.trim())}
                      className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Use "{discoveryQuery.trim()}" as custom model ID
                    </button>
                  ) : (
                    "No upstream models returned. Enter an upstream model ID below."
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[var(--separator)]">
                  {visibleDiscovery.map((item) => {
                    const selected = upstreamName === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectDiscoveredModel(item)}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] transition cursor-pointer ${
                          selected
                            ? "bg-[var(--card)] font-semibold text-[var(--text)]"
                            : "hover:bg-[var(--card)] text-[var(--text)]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-[12px] font-medium">
                            {item.id}
                          </div>
                          {item.display_name && item.display_name !== item.id && (
                            <div className="truncate text-[11px] text-[var(--text-tertiary)]">
                              {item.display_name}
                            </div>
                          )}
                        </div>
                        {item.context_limit && (
                          <span className="shrink-0 rounded-[6px] bg-[var(--pill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            {formatCompact(item.context_limit)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredDiscovery.length > MAX_DISCOVERY_ROWS && (
                    <div className="px-3 py-2 text-center text-[11px] text-[var(--text-tertiary)]">
                      Showing first {MAX_DISCOVERY_ROWS} of{" "}
                      {filteredDiscovery.length} models. Type above to narrow
                      results.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="model-upstream-id" className="mb-1.5">
              Upstream Model ID
            </FieldLabel>
            <Input
              id="model-upstream-id"
              required
              placeholder="e.g. gemini-2.5-flash"
              value={upstreamName}
              onChange={(e) => setUpstreamName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="model-alias" className="mb-1.5">
                Alias (optional)
              </FieldLabel>
              <Input
                id="model-alias"
                placeholder="e.g. fast-model"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="model-context-limit" className="mb-1.5">
                Context Limit (optional)
              </FieldLabel>
              <Input
                id="model-context-limit"
                inputMode="numeric"
                placeholder="e.g. 128000"
                value={contextLimit}
                error={contextError}
                onChange={(e) => {
                  setContextLimit(e.target.value);
                  if (contextError) setContextError("");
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
              disabled={!providerId || !upstreamName.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Model"
        description={`Delete model "${deleteTarget?.alias || deleteTarget?.upstream_name}"?`}
        loading={deleting}
        onConfirm={confirmDeleteModel}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

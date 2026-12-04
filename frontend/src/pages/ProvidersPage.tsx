import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { apiRequest } from "../api/client";
import type { ProviderItem, ProviderKeyItem } from "../api/types";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { useToast } from "../context/ToastContext";
import { formatAdapter, formatStrategy } from "../utils/format";
import { getErrorMessage } from "../utils/validation";

export function ProvidersPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [pName, setPName] = useState("");
  const [pAdapter, setPAdapter] = useState<"gemini" | "nvidia_nim">("gemini");
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      setLoadError(null);
      try {
        const [pData, kData] = await Promise.all([
          cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
          cachedApiRequest<ProviderKeyItem[]>("/api/admin/keys", { force }),
        ]);
        setProviders(pData);
        setKeys(kData);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load providers");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreateModal() {
    setPName("");
    setPAdapter("gemini");
    setCreateOpen(true);
  }

  async function createProvider(e: FormEvent) {
    e.preventDefault();
    if (!pName.trim()) return;
    setCreating(true);
    try {
      await apiRequest<ProviderItem>("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({ name: pName.trim(), adapter_type: pAdapter }),
      });
      invalidateApiCache("/api/admin/providers");
      invalidateApiCache("/api/admin/analytics");
      setCreateOpen(false);
      pushToast("Provider added", "success");
      await loadData(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to add provider"), "error");
    } finally {
      setCreating(false);
    }
  }

  const healthyCount = useMemo(
    () =>
      providers.filter((p) => p.is_enabled && p.health_status === "healthy")
        .length,
    [providers]
  );
  const activeKeyCount = useMemo(
    () => keys.filter((k) => k.status === "active").length,
    [keys]
  );
  const keyCountByProvider = useMemo(() => {
    const counts = new Map<string, number>();
    for (const k of keys) {
      counts.set(k.provider_id, (counts.get(k.provider_id) ?? 0) + 1);
    }
    return counts;
  }, [keys]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Providers"
        chips={
          !loading && providers.length > 0 ? (
            <>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {healthyCount}/{providers.length} healthy
              </span>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {activeKeyCount} active {activeKeyCount === 1 ? "key" : "keys"}
              </span>
            </>
          ) : undefined
        }
        actions={
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" /> New
          </Button>
        }
      />

      {loading ? (
        <SkeletonListCard rows={4} />
      ) : loadError && providers.length === 0 ? (
        <SectionError message={loadError} onRetry={() => loadData(true)} />
      ) : providers.length === 0 ? (
        <EmptyState
          title="No providers configured"
          description="Add an upstream AI provider to store encrypted API key pools and discover models."
          action={
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" /> Add Provider
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {providers.map((provider) => {
            const keyCount = keyCountByProvider.get(provider.id) ?? 0;
            return (
              <Link
                key={provider.id}
                to={`/providers/${provider.id}`}
                className="block rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Card
                  variant="surface"
                  className="flex h-full flex-col justify-between gap-3 p-4 transition hover:opacity-90"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <StatusDot
                        status={
                          provider.is_enabled
                            ? provider.health_status
                            : "disabled"
                        }
                      />
                      <h3 className="truncate text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                        {provider.name}
                      </h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {keyCount} {keyCount === 1 ? "key" : "keys"}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
                    </div>
                  </div>

                  <div className="ml-4 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--text-secondary)]">
                      {formatAdapter(provider.adapter_type)}
                    </span>
                    <span className="font-medium text-[var(--text-tertiary)]">
                      {formatStrategy(provider.key_selection_strategy)}
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Provider"
        maxWidth="max-w-md"
      >
        <form onSubmit={createProvider} className="space-y-4">
          <div>
            <FieldLabel htmlFor="new-provider-name" className="mb-1.5">
              Provider Name
            </FieldLabel>
            <Input
              id="new-provider-name"
              required
              placeholder="e.g. Google AI"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel className="mb-1.5">Adapter Type</FieldLabel>
            <SegmentedControl<"gemini" | "nvidia_nim">
              fullWidth
              ariaLabel="Adapter type"
              value={pAdapter}
              onChange={setPAdapter}
              options={[
                { value: "gemini", label: "Google Gemini" },
                { value: "nvidia_nim", label: "NVIDIA NIM" },
              ]}
            />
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
              loading={creating}
              disabled={!pName.trim()}
            >
              Create
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

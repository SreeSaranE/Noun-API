import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { apiRequest } from "../api/client";
import type { ProviderItem, ProviderKeyItem } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
import { ActionPill } from "../components/ui/ActionPill";
import { BentoTile } from "../components/ui/BentoTile";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { QuotaBar } from "../components/ui/QuotaBar";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { Switch } from "../components/ui/Switch";
import { useToast } from "../context/ToastContext";
import { formatAdapter, formatCompact, formatStrategy } from "../utils/format";
import {
  getErrorMessage,
  parseOptionalPositiveInt,
  parsePositiveInt,
} from "../utils/validation";

export function ProviderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [provider, setProvider] = useState<ProviderItem | null>(null);
  const [keys, setKeys] = useState<ProviderKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const [kLabel, setKLabel] = useState("");
  const [kSecret, setKSecret] = useState("");
  const [kPriority, setKPriority] = useState("100");
  const [kQuotaLimit, setKQuotaLimit] = useState("");
  const [kPriorityError, setKPriorityError] = useState("");
  const [kQuotaError, setKQuotaError] = useState("");
  const [addingKey, setAddingKey] = useState(false);

  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [resettingKeyId, setResettingKeyId] = useState<string | null>(null);
  const [deleteKeyTarget, setDeleteKeyTarget] =
    useState<ProviderKeyItem | null>(null);
  const [confirmDeleteProvider, setConfirmDeleteProvider] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      if (!id) return;
      setLoadError(null);
      try {
        const [provList, providerKeys] = await Promise.all([
          cachedApiRequest<ProviderItem[]>("/api/admin/providers", { force }),
          cachedApiRequest<ProviderKeyItem[]>(
            `/api/admin/keys?provider_id=${encodeURIComponent(id)}`,
            { force }
          ),
        ]);
        const found = provList.find((p) => p.id === id) || null;
        setProvider(found);
        setKeys(providerKeys);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load provider");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [id, pushToast]
  );

  useEffect(() => {
    setProvider(null);
    setKeys([]);
    setLoading(true);
    loadData();
  }, [id, loadData]);

  async function toggleEnabled(nextEnabled: boolean) {
    if (!provider) return;
    const previous = provider.is_enabled;
    setProvider({ ...provider, is_enabled: nextEnabled });
    try {
      const updated = await apiRequest<ProviderItem>(
        `/api/admin/providers/${provider.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: nextEnabled }),
        }
      );
      invalidateApiCache("/api/admin/providers");
      invalidateApiCache("/api/admin/analytics");
      setProvider(updated);
    } catch (err) {
      setProvider((prev) =>
        prev ? { ...prev, is_enabled: previous } : prev
      );
      pushToast(getErrorMessage(err, "Failed to update provider"), "error");
    }
  }

  function openAddKeyModal() {
    setKLabel("");
    setKSecret("");
    setKPriority("100");
    setKQuotaLimit("");
    setKPriorityError("");
    setKQuotaError("");
    setAddKeyOpen(true);
  }

  async function handleAddKey(e: FormEvent) {
    e.preventDefault();
    if (!provider) return;

    const parsedPriority = parsePositiveInt(kPriority, "Priority", 100);
    if (parsedPriority.error) {
      setKPriorityError(parsedPriority.error);
      return;
    }
    const parsedQuota = parseOptionalPositiveInt(kQuotaLimit, "Token cap");
    if (parsedQuota.error) {
      setKQuotaError(parsedQuota.error);
      return;
    }

    setAddingKey(true);
    try {
      await apiRequest(`/api/admin/providers/${provider.id}/keys`, {
        method: "POST",
        body: JSON.stringify({
          label: kLabel.trim(),
          api_key: kSecret.trim(),
          priority: parsedPriority.value,
          manual_quota_limit: parsedQuota.value,
        }),
      });
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      setAddKeyOpen(false);
      pushToast("Upstream API key encrypted & saved", "success");
      await loadData(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to add key"), "error");
    } finally {
      setAddingKey(false);
    }
  }

  async function testKey(keyId: string) {
    setTestingKeyId(keyId);
    try {
      const res = await apiRequest<{ valid: boolean; message: string }>(
        `/api/admin/keys/${keyId}/test`,
        { method: "POST" }
      );
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      pushToast(res.message, res.valid ? "success" : "error");
      await loadData(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Key test failed"), "error");
    } finally {
      setTestingKeyId(null);
    }
  }

  async function resetKey(keyId: string) {
    setResettingKeyId(keyId);
    try {
      await apiRequest(`/api/admin/keys/${keyId}/reset`, { method: "POST" });
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Key status reset to active", "success");
      await loadData(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to reset key"), "error");
    } finally {
      setResettingKeyId(null);
    }
  }

  async function confirmDeleteKey() {
    if (!deleteKeyTarget || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/keys/${deleteKeyTarget.id}`, {
        method: "DELETE",
      });
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Key deleted", "info");
      setDeleteKeyTarget(null);
      await loadData(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete key"), "error");
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteProvider() {
    if (!provider || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/providers/${provider.id}`, {
        method: "DELETE",
      });
      invalidateApiCache("/api/admin/providers");
      invalidateApiCache("/api/admin/keys");
      invalidateApiCache("/api/admin/models");
      invalidateApiCache("/api/admin/routing");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Provider deleted", "info");
      navigate("/providers", { replace: true });
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete provider"), "error");
    } finally {
      setDeleting(false);
    }
  }

  const totalRequests = useMemo(
    () => keys.reduce((sum, k) => sum + k.total_requests, 0),
    [keys]
  );
  const totalTokens = useMemo(
    () => keys.reduce((sum, k) => sum + k.estimated_tokens, 0),
    [keys]
  );

  if (loading) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Provider"
          size="detail"
          backTo="/providers"
          backLabel="Providers"
        />
        <SkeletonListCard rows={4} />
      </div>
    );
  }

  if (loadError && !provider) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Provider"
          size="detail"
          backTo="/providers"
          backLabel="Providers"
        />
        <SectionError message={loadError} onRetry={() => loadData(true)} />
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Provider not found"
          size="detail"
          backTo="/providers"
          backLabel="Providers"
        />
        <EmptyState
          title="Provider not found"
          description="This provider may have been deleted."
          action={
            <Button onClick={() => navigate("/providers", { replace: true })}>
              Back to Providers
            </Button>
          }
        />
      </div>
    );
  }

  const effectiveStatus = provider.is_enabled
    ? provider.health_status
    : "disabled";

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={provider.name}
        subtitle={`${formatAdapter(provider.adapter_type)} · ${formatStrategy(
          provider.key_selection_strategy
        )}`}
        size="detail"
        backTo="/providers"
        backLabel="Providers"
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmDeleteProvider(true)}
            className="text-[var(--danger)] hover:bg-rose-500/10"
            aria-label="Delete provider"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3">
        <BentoTile label="Requests" value={formatCompact(totalRequests)} />
        <BentoTile label="Tokens" value={formatCompact(totalTokens)} />
      </div>

      <Card
        variant="bordered"
        className="flex items-center justify-between gap-4 p-4"
      >
        <div className="flex min-w-0 items-center gap-3">
          <StatusDot status={effectiveStatus} />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold capitalize text-[var(--text)]">
              {effectiveStatus.replace(/_/g, " ")}
            </div>
            {provider.base_url && (
              <div className="truncate font-mono text-[12px] text-[var(--text-secondary)]">
                {provider.base_url}
              </div>
            )}
          </div>
        </div>
        <Switch
          checked={provider.is_enabled}
          onChange={toggleEnabled}
          ariaLabel={`Toggle ${provider.name}`}
        />
      </Card>

      <div className="space-y-3">
        <BlockLabel
          action={
            <Button variant="secondary" size="sm" onClick={openAddKeyModal}>
              <Plus className="h-3.5 w-3.5" /> Add Key
            </Button>
          }
        >
          Upstream Keys ({keys.length})
        </BlockLabel>

        {keys.length === 0 ? (
          <EmptyState
            title="No upstream keys"
            description="Add at least one encrypted upstream API key to route traffic to this provider."
            action={
              <Button onClick={openAddKeyModal}>
                <Plus className="h-4 w-4" /> Add Upstream Key
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {keys.map((k) => (
              <Card key={k.id} variant="surface" className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-[var(--text)]">
                        {k.label}
                      </span>
                      <code className="text-[12px] text-[var(--text-tertiary)]">
                        {k.key_hint}
                      </code>
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      {formatCompact(k.successful_requests)}/
                      {formatCompact(k.total_requests)} reqs · Priority{" "}
                      {k.priority}
                      {k.rate_limit_events > 0
                        ? ` · ${k.rate_limit_events} 429s`
                        : ""}
                    </div>
                  </div>
                  <StatusBadge status={k.status} />
                </div>

                <QuotaBar
                  used={k.estimated_tokens}
                  limit={k.manual_quota_limit}
                />

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <ActionPill
                    loading={testingKeyId === k.id}
                    onClick={() => testKey(k.id)}
                  >
                    Test
                  </ActionPill>
                  {k.status !== "active" && (
                    <ActionPill
                      loading={resettingKeyId === k.id}
                      onClick={() => resetKey(k.id)}
                    >
                      Reset
                    </ActionPill>
                  )}
                  <ActionPill
                    tone="danger"
                    onClick={() => setDeleteKeyTarget(k)}
                  >
                    Delete
                  </ActionPill>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={addKeyOpen}
        onClose={() => setAddKeyOpen(false)}
        title="Add Upstream Key"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAddKey} className="space-y-4">
          <div>
            <FieldLabel htmlFor="provider-key-label" className="mb-1.5">
              Label
            </FieldLabel>
            <Input
              id="provider-key-label"
              required
              placeholder="e.g. Primary Key 1"
              value={kLabel}
              onChange={(e) => setKLabel(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="provider-key-secret" className="mb-1.5">
              API Key
            </FieldLabel>
            <Input
              id="provider-key-secret"
              required
              type="password"
              autoComplete="new-password"
              placeholder="Upstream secret key"
              value={kSecret}
              onChange={(e) => setKSecret(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="provider-key-priority" className="mb-1.5">
                Priority
              </FieldLabel>
              <Input
                id="provider-key-priority"
                inputMode="numeric"
                placeholder="100"
                value={kPriority}
                error={kPriorityError}
                onChange={(e) => {
                  setKPriority(e.target.value);
                  if (kPriorityError) setKPriorityError("");
                }}
              />
            </div>
            <div>
              <FieldLabel htmlFor="provider-key-quota" className="mb-1.5">
                Token Cap (optional)
              </FieldLabel>
              <Input
                id="provider-key-quota"
                inputMode="numeric"
                placeholder="Unlimited"
                value={kQuotaLimit}
                error={kQuotaError}
                onChange={(e) => {
                  setKQuotaLimit(e.target.value);
                  if (kQuotaError) setKQuotaError("");
                }}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAddKeyOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={addingKey}
              disabled={!kLabel.trim() || !kSecret.trim()}
            >
              Save Key
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteKeyTarget)}
        title="Delete Upstream Key"
        description={`Delete key "${deleteKeyTarget?.label}"? Active gateway traffic using this key will fail over to remaining keys.`}
        loading={deleting}
        onConfirm={confirmDeleteKey}
        onCancel={() => setDeleteKeyTarget(null)}
      />

      <ConfirmDialog
        open={confirmDeleteProvider}
        title="Delete Provider"
        description={`Delete provider "${provider.name}" and all its upstream keys and models?`}
        loading={deleting}
        onConfirm={handleDeleteProvider}
        onCancel={() => setConfirmDeleteProvider(false)}
      />
    </div>
  );
}

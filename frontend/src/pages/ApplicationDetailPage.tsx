import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { apiRequest } from "../api/client";
import type {
  AppKeyInfo,
  ApplicationItem,
  ModelItem,
  ProviderItem,
} from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { SecretKeyBanner } from "../components/SecretKeyBanner";
import { StatusBadge } from "../components/StatusBadge";
import { ActionPill } from "../components/ui/ActionPill";
import { BentoTile } from "../components/ui/BentoTile";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { MultiSelect } from "../components/ui/MultiSelect";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { Switch } from "../components/ui/Switch";
import { useToast } from "../context/ToastContext";
import { formatAdapter, formatCompact, formatKeyTimestamp } from "../utils/format";
import { getErrorMessage, parseOptionalPositiveInt } from "../utils/validation";

interface DetailLocationState {
  generatedApiKey?: string;
  generatedKeyId?: string | null;
}

export function ApplicationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const initialState = (location.state as DetailLocationState | null) ?? null;

  const [app, setApp] = useState<ApplicationItem | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [limitsMetaLoaded, setLimitsMetaLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tab, setTab] = useState<"keys" | "limits">("keys");
  const [newKey, setNewKey] = useState<string | null>(
    () => initialState?.generatedApiKey ?? null
  );
  const [newKeyId, setNewKeyId] = useState<string | null>(
    () => initialState?.generatedKeyId ?? null
  );
  const [generatingKey, setGeneratingKey] = useState(false);

  useEffect(() => {
    const navState = (location.state as DetailLocationState | null) ?? null;
    if (navState?.generatedApiKey) {
      setNewKey(navState.generatedApiKey);
      setNewKeyId(navState.generatedKeyId ?? null);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);
  const [confirmDeleteApp, setConfirmDeleteApp] = useState(false);
  const [deleteKeyTarget, setDeleteKeyTarget] = useState<AppKeyInfo | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  // Limits form state
  const [rpm, setRpm] = useState("");
  const [rpd, setRpd] = useState("");
  const [tpd, setTpd] = useState("");
  const [concurrent, setConcurrent] = useState("");
  const [allowedProviders, setAllowedProviders] = useState<string[]>([]);
  const [allowedModels, setAllowedModels] = useState<string[]>([]);
  const [limitErrors, setLimitErrors] = useState<{
    rpm?: string;
    rpd?: string;
    tpd?: string;
    concurrent?: string;
  }>({});
  const [savingLimits, setSavingLimits] = useState(false);

  const loadApp = useCallback(
    async (force = false) => {
      setLoadError(null);
      try {
        const appList = await cachedApiRequest<ApplicationItem[]>(
          "/api/admin/applications",
          { force }
        );
        const found = appList.find((a) => a.id === id) || null;
        setApp(found);
        if (found) {
          setRpm(found.rpm_limit !== null ? String(found.rpm_limit) : "");
          setRpd(found.rpd_limit !== null ? String(found.rpd_limit) : "");
          setTpd(found.tpd_limit !== null ? String(found.tpd_limit) : "");
          setConcurrent(
            found.max_concurrent !== null ? String(found.max_concurrent) : ""
          );
          setAllowedProviders(found.allowed_providers || []);
          setAllowedModels(found.allowed_models || []);
        }
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load application");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [id, pushToast]
  );

  useEffect(() => {
    setApp(null);
    setLoading(true);
    loadApp();
  }, [id, loadApp]);

  useEffect(() => {
    if (tab !== "limits" || limitsMetaLoaded) return;
    let cancelled = false;
    Promise.all([
      cachedApiRequest<ProviderItem[]>("/api/admin/providers"),
      cachedApiRequest<ModelItem[]>("/api/admin/models"),
    ])
      .then(([provList, modelList]) => {
        if (cancelled) return;
        setProviders(provList);
        setModels(modelList);
        setLimitsMetaLoaded(true);
      })
      .catch((err) => {
        if (!cancelled) {
          pushToast(
            getErrorMessage(err, "Failed to load providers/models"),
            "error"
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, limitsMetaLoaded, pushToast]);

  async function toggleActive(nextActive: boolean) {
    if (!app) return;
    const previous = app.is_active;
    setApp({ ...app, is_active: nextActive });
    try {
      const updated = await apiRequest<ApplicationItem>(
        `/api/admin/applications/${app.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_active: nextActive }),
        }
      );
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      setApp(updated);
    } catch (err) {
      setApp((prev) => (prev ? { ...prev, is_active: previous } : prev));
      pushToast(getErrorMessage(err, "Failed to update application"), "error");
    }
  }

  async function generateKey() {
    if (!app || generatingKey) return;
    setGeneratingKey(true);
    try {
      const res = await apiRequest<{ key: AppKeyInfo; generated_api_key: string }>(
        `/api/admin/applications/${app.id}/keys`,
        { method: "POST", body: JSON.stringify({ label: formatKeyTimestamp() }) }
      );
      invalidateApiCache("/api/admin/applications");
      setNewKey(res.generated_api_key);
      setNewKeyId(res.key?.id ?? null);
      pushToast("New application key generated", "success");
      await loadApp(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to generate key"), "error");
    } finally {
      setGeneratingKey(false);
    }
  }

  async function confirmDeleteKey() {
    if (!app || !deleteKeyTarget || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(
        `/api/admin/applications/${app.id}/keys/${deleteKeyTarget.id}`,
        { method: "DELETE" }
      );
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      pushToast("API key deleted", "info");
      setDeleteKeyTarget(null);
      await loadApp(true);
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete key"), "error");
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteApp() {
    if (!app || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, {
        method: "DELETE",
      });
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      pushToast("Application deleted", "info");
      navigate("/applications", { replace: true });
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to delete application"), "error");
    } finally {
      setDeleting(false);
    }
  }

  async function saveLimits(e: FormEvent) {
    e.preventDefault();
    if (!app) return;

    const pRpm = parseOptionalPositiveInt(rpm, "RPM limit");
    const pRpd = parseOptionalPositiveInt(rpd, "RPD limit");
    const pTpd = parseOptionalPositiveInt(tpd, "TPD limit");
    const pConc = parseOptionalPositiveInt(concurrent, "Max concurrent");

    if (pRpm.error || pRpd.error || pTpd.error || pConc.error) {
      setLimitErrors({
        rpm: pRpm.error,
        rpd: pRpd.error,
        tpd: pTpd.error,
        concurrent: pConc.error,
      });
      return;
    }

    setSavingLimits(true);
    try {
      const updated = await apiRequest<ApplicationItem>(
        `/api/admin/applications/${app.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            rpm_limit: pRpm.value,
            rpd_limit: pRpd.value,
            tpd_limit: pTpd.value,
            max_concurrent: pConc.value,
            allowed_providers:
              allowedProviders.length > 0 ? allowedProviders : null,
            allowed_models: allowedModels.length > 0 ? allowedModels : null,
          }),
        }
      );
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      setApp(updated);
      pushToast("Limits & restrictions saved", "success");
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to save limits"), "error");
    } finally {
      setSavingLimits(false);
    }
  }

  const providerOptions = useMemo(
    () =>
      providers.map((p) => ({
        value: p.name,
        label: p.name,
        subtitle: formatAdapter(p.adapter_type),
      })),
    [providers]
  );

  const modelOptions = useMemo(() => {
    const provNameById = new Map(providers.map((p) => [p.id, p.name]));
    const seen = new Set<string>();
    return models.reduce<{ value: string; label: string; subtitle?: string }[]>(
      (acc, m) => {
        const val = m.alias || m.upstream_name;
        if (seen.has(val)) return acc;
        seen.add(val);
        const pName = provNameById.get(m.provider_id);
        acc.push({
          value: val,
          label: val,
          subtitle: m.alias
            ? `${pName ? `${pName} · ` : ""}${m.upstream_name}`
            : pName,
        });
        return acc;
      },
      []
    );
  }, [models, providers]);

  if (loading) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Application"
          size="detail"
          backTo="/applications"
          backLabel="Applications"
        />
        <SkeletonListCard rows={4} />
      </div>
    );
  }

  if (loadError && !app) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Application"
          size="detail"
          backTo="/applications"
          backLabel="Applications"
        />
        <SectionError message={loadError} onRetry={() => loadApp(true)} />
      </div>
    );
  }

  if (!app) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageHeader
          title="Application not found"
          size="detail"
          backTo="/applications"
          backLabel="Applications"
        />
        <EmptyState
          title="Application not found"
          description="This application may have been deleted."
          action={
            <Button onClick={() => navigate("/applications", { replace: true })}>
              Back to Applications
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={app.name}
        subtitle={app.description || undefined}
        size="detail"
        backTo="/applications"
        backLabel="Applications"
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmDeleteApp(true)}
            className="text-[var(--danger)] hover:bg-rose-500/10"
            aria-label="Delete application"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        }
      />

      {newKey && (
        <SecretKeyBanner
          secretKey={newKey}
          onDismiss={() => {
            setNewKey(null);
            setNewKeyId(null);
          }}
        />
      )}

      <div className="grid grid-cols-2 gap-3">
        <BentoTile
          label="Requests"
          value={formatCompact(app.total_requests)}
        />
        <BentoTile label="Tokens" value={formatCompact(app.total_tokens)} />
      </div>

      <Card variant="bordered" className="flex items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-3">
          <StatusDot tone={app.is_active ? "success" : "neutral"} />
          <div>
            <div className="text-[15px] font-semibold text-[var(--text)]">
              {app.is_active ? "Enabled" : "Disabled"}
            </div>
            <div className="text-[13px] text-[var(--text-secondary)]">
              {app.is_active
                ? "Accepting gateway requests with valid am_ keys"
                : "All requests from this application are blocked (403)"}
            </div>
          </div>
        </div>
        <Switch
          checked={app.is_active}
          onChange={toggleActive}
          ariaLabel={`Toggle ${app.name}`}
        />
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<"keys" | "limits">
          ariaLabel="Application sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "keys", label: "Keys", count: app.keys.length },
            { value: "limits", label: "Limits" },
          ]}
        />

        {tab === "keys" && (
          <Button
            variant="secondary"
            size="sm"
            loading={generatingKey}
            onClick={generateKey}
          >
            <Plus className="h-3.5 w-3.5" /> Generate
          </Button>
        )}
      </div>

      {tab === "keys" ? (
        app.keys.length === 0 ? (
          <EmptyState
            title="No API keys"
            description="Generate an am_ key to authenticate this application."
            action={
              <Button loading={generatingKey} onClick={generateKey}>
                <Plus className="h-4 w-4" /> Generate Key
              </Button>
            }
          />
        ) : (
          <Card
            variant="surface"
            className="divide-y divide-[var(--separator)] px-4"
          >
            {app.keys.map((k) => (
              <div
                key={k.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-medium text-[var(--text)]">
                      {k.label}
                    </span>
                    {newKeyId === k.id && (
                      <span className="rounded-[6px] bg-[var(--card)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--success)]">
                        Just created
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                    <code className="font-mono">{k.key_prefix}...</code>
                    <span>
                      · Created {new Date(k.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <StatusBadge status={k.is_active ? "active" : "disabled"} />
                  <ActionPill
                    tone="danger"
                    onClick={() => setDeleteKeyTarget(k)}
                  >
                    Delete
                  </ActionPill>
                </div>
              </div>
            ))}
          </Card>
        )
      ) : (
        <Card variant="surface" className="p-5">
          <form onSubmit={saveLimits} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="app-rpm-limit" className="mb-1.5">
                  RPM Limit
                </FieldLabel>
                <Input
                  id="app-rpm-limit"
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className="bg-[var(--card)]"
                  value={rpm}
                  error={limitErrors.rpm}
                  onChange={(e) => {
                    setRpm(e.target.value);
                    if (limitErrors.rpm)
                      setLimitErrors((prev) => ({ ...prev, rpm: undefined }));
                  }}
                />
              </div>
              <div>
                <FieldLabel htmlFor="app-rpd-limit" className="mb-1.5">
                  RPD Limit
                </FieldLabel>
                <Input
                  id="app-rpd-limit"
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className="bg-[var(--card)]"
                  value={rpd}
                  error={limitErrors.rpd}
                  onChange={(e) => {
                    setRpd(e.target.value);
                    if (limitErrors.rpd)
                      setLimitErrors((prev) => ({ ...prev, rpd: undefined }));
                  }}
                />
              </div>
              <div>
                <FieldLabel htmlFor="app-tpd-limit" className="mb-1.5">
                  TPD Limit
                </FieldLabel>
                <Input
                  id="app-tpd-limit"
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className="bg-[var(--card)]"
                  value={tpd}
                  error={limitErrors.tpd}
                  onChange={(e) => {
                    setTpd(e.target.value);
                    if (limitErrors.tpd)
                      setLimitErrors((prev) => ({ ...prev, tpd: undefined }));
                  }}
                />
              </div>
              <div>
                <FieldLabel htmlFor="app-max-concurrent" className="mb-1.5">
                  Max Concurrent
                </FieldLabel>
                <Input
                  id="app-max-concurrent"
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className="bg-[var(--card)]"
                  value={concurrent}
                  error={limitErrors.concurrent}
                  onChange={(e) => {
                    setConcurrent(e.target.value);
                    if (limitErrors.concurrent)
                      setLimitErrors((prev) => ({
                        ...prev,
                        concurrent: undefined,
                      }));
                  }}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="app-allowed-providers" className="mb-1.5">
                Allowed Providers (empty = all)
              </FieldLabel>
              <MultiSelect
                id="app-allowed-providers"
                options={providerOptions}
                selected={allowedProviders}
                onChange={setAllowedProviders}
                placeholder="All providers allowed"
                emptyText="No providers configured"
                ariaLabel="Allowed providers"
              />
            </div>

            <div>
              <FieldLabel htmlFor="app-allowed-models" className="mb-1.5">
                Allowed Models (empty = all)
              </FieldLabel>
              <MultiSelect
                id="app-allowed-models"
                options={modelOptions}
                selected={allowedModels}
                onChange={setAllowedModels}
                placeholder="All models allowed"
                emptyText="No models registered"
                ariaLabel="Allowed models"
              />
            </div>

            <div className="pt-1">
              <Button type="submit" loading={savingLimits}>
                Save Limits
              </Button>
            </div>
          </form>
        </Card>
      )}

      <ConfirmDialog
        open={confirmDeleteApp}
        title="Delete Application"
        description={`Delete "${app.name}" and revoke all its API keys?`}
        loading={deleting}
        onConfirm={handleDeleteApp}
        onCancel={() => setConfirmDeleteApp(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteKeyTarget)}
        title="Delete Application Key"
        description={`Revoke and delete key "${deleteKeyTarget?.label}" (${deleteKeyTarget?.key_prefix}...)? Clients using this key will immediately receive 401 Unauthorized.`}
        loading={deleting}
        onConfirm={confirmDeleteKey}
        onCancel={() => setDeleteKeyTarget(null)}
      />
    </div>
  );
}

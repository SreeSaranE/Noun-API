import { FormEvent, useCallback, useEffect, useState } from "react";
import { Copy, Plus, Trash2, X } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../context/ToastContext";

interface AppKey {
  id: string;
  label: string;
  key_prefix: string;
  is_active: boolean;
}

interface ApplicationItem {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  allowed_providers: string[] | null;
  allowed_models: string[] | null;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpd_limit: number | null;
  max_concurrent: number | null;
  total_requests: number;
  total_tokens: number;
  keys: AppKey[];
}

export function ApplicationsPage() {
  const { pushToast } = useToast();
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rpmLimit, setRpmLimit] = useState("");
  const [newSecretKey, setNewSecretKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationItem | null>(null);
  const [editTarget, setEditTarget] = useState<ApplicationItem | null>(null);
  const [editRpm, setEditRpm] = useState("");
  const [editRpd, setEditRpd] = useState("");
  const [editTpd, setEditTpd] = useState("");
  const [editConcurrent, setEditConcurrent] = useState("");
  const [editProviders, setEditProviders] = useState("");
  const [editModels, setEditModels] = useState("");

  const loadApps = useCallback(async () => {
    try {
      const data = await apiRequest<ApplicationItem[]>("/api/admin/applications");
      setApps(data);
    } catch (err: any) {
      pushToast(err.message || "Failed to load applications", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      const created = await apiRequest<ApplicationItem & { generated_api_key: string }>(
        "/api/admin/applications",
        {
          method: "POST",
          body: JSON.stringify({
            name,
            description: description || null,
            rpm_limit: rpmLimit ? Number(rpmLimit) : null,
          }),
        }
      );
      setNewSecretKey(created.generated_api_key);
      setName("");
      setDescription("");
      setRpmLimit("");
      pushToast("Application created", "success");
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function generateKey(appId: string) {
    try {
      const res = await apiRequest<{ generated_api_key: string }>(
        `/api/admin/applications/${appId}/keys`,
        { method: "POST", body: JSON.stringify({ label: "New Key" }) }
      );
      setNewSecretKey(res.generated_api_key);
      pushToast("New application key generated", "success");
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function revokeKey(appId: string, keyId: string) {
    try {
      await apiRequest(`/api/admin/applications/${appId}/keys/${keyId}/revoke`, {
        method: "POST",
      });
      pushToast("Key revoked", "info");
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function toggleApp(app: ApplicationItem) {
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !app.is_active }),
      });
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/admin/applications/${deleteTarget.id}`, { method: "DELETE" });
      pushToast("Application deleted", "info");
      setDeleteTarget(null);
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  function openEdit(app: ApplicationItem) {
    setEditTarget(app);
    setEditRpm(app.rpm_limit ? String(app.rpm_limit) : "");
    setEditRpd(app.rpd_limit ? String(app.rpd_limit) : "");
    setEditTpd(app.tpd_limit ? String(app.tpd_limit) : "");
    setEditConcurrent(app.max_concurrent ? String(app.max_concurrent) : "");
    setEditProviders((app.allowed_providers || []).join(", "));
    setEditModels((app.allowed_models || []).join(", "));
  }

  async function saveLimits(e: FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    const parseList = (raw: string) => {
      const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
      return items.length > 0 ? items : null;
    };
    try {
      await apiRequest(`/api/admin/applications/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          rpm_limit: editRpm ? Number(editRpm) : null,
          rpd_limit: editRpd ? Number(editRpd) : null,
          tpd_limit: editTpd ? Number(editTpd) : null,
          max_concurrent: editConcurrent ? Number(editConcurrent) : null,
          allowed_providers: parseList(editProviders),
          allowed_models: parseList(editModels),
        }),
      });
      pushToast("Limits & restrictions updated", "success");
      setEditTarget(null);
      loadApps();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        subtitle="Manage client apps, am_ API keys, rate limits, and provider access."
      />

      {newSecretKey && (
        <Card className="border-emerald-500/30 bg-emerald-500/8 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[14px] font-semibold text-emerald-700 dark:text-emerald-300">
              Save this API key now — it will not be shown again:
            </div>
            <button
              type="button"
              onClick={() => setNewSecretKey(null)}
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
              aria-label="Dismiss API key banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 break-all rounded-lg border border-[var(--separator)] bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--text)]">
              {newSecretKey}
            </code>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(newSecretKey);
                  pushToast("Copied to clipboard", "success");
                } catch {
                  pushToast("Failed to copy", "error");
                }
              }}
              aria-label="Copy API key"
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Input
            required
            placeholder="Application Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            type="number"
            min={1}
            placeholder="RPM limit (optional)"
            value={rpmLimit}
            onChange={(e) => setRpmLimit(e.target.value)}
          />
          <Button type="submit">
            <Plus className="h-4 w-4" /> Create Application
          </Button>
        </form>
      </Card>

      {loading ? (
        <div className="text-[14px] text-[var(--text-secondary)]">
          Loading applications...
        </div>
      ) : apps.length === 0 ? (
        <EmptyState
          title="No applications registered yet"
          description="Create an application above to generate an am_ client API key."
        />
      ) : (
        <div className="space-y-4">
          {apps.map((app) => (
            <Card key={app.id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-[18px] font-semibold text-[var(--text)]">
                      {app.name}
                    </h3>
                    <StatusBadge status={app.is_active ? "active" : "disabled"} />
                  </div>
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                    {app.total_requests} requests · {app.total_tokens.toLocaleString()} tokens
                    {app.rpm_limit ? ` · RPM limit: ${app.rpm_limit}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => openEdit(app)}>
                    Limits
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => generateKey(app.id)}
                  >
                    + Generate Key
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => toggleApp(app)}>
                    {app.is_active ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(app)}
                    className="text-[var(--danger)] hover:bg-rose-500/10"
                    aria-label="Delete application"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 divide-y divide-[var(--separator)] rounded-xl border border-[var(--separator)] bg-[var(--surface)]">
                {app.keys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between px-3.5 py-2.5 text-[13px]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-medium text-[var(--text)]">{k.label}</span>
                      <code className="text-[12px] text-[var(--text-secondary)]">
                        {k.key_prefix}...
                      </code>
                      <StatusBadge status={k.is_active ? "active" : "disabled"} />
                    </div>
                    {k.is_active && (
                      <button
                        onClick={() => revokeKey(app.id, k.id)}
                        className="text-[13px] font-medium text-[var(--danger)] hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Application"
        description={`Delete "${deleteTarget?.name}" and revoke all its API keys?`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Limits & Restrictions — ${editTarget?.name ?? ""}`}
      >
        <form onSubmit={saveLimits} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel className="mb-1">RPM Limit</FieldLabel>
              <Input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={editRpm}
                onChange={(e) => setEditRpm(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel className="mb-1">RPD Limit</FieldLabel>
              <Input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={editRpd}
                onChange={(e) => setEditRpd(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel className="mb-1">TPD Limit</FieldLabel>
              <Input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={editTpd}
                onChange={(e) => setEditTpd(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel className="mb-1">Max Concurrent</FieldLabel>
              <Input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={editConcurrent}
                onChange={(e) => setEditConcurrent(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel className="mb-1">
              Allowed Providers (comma-separated names, empty = all)
            </FieldLabel>
            <Input
              placeholder="Google AI, NVIDIA NIM"
              value={editProviders}
              onChange={(e) => setEditProviders(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel className="mb-1">
              Allowed Models (comma-separated names/aliases, empty = all)
            </FieldLabel>
            <Input
              placeholder="fast-model, gemini-2.5-flash"
              value={editModels}
              onChange={(e) => setEditModels(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

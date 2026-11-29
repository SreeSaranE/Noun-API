import { FormEvent, useCallback, useEffect, useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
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
      <h1 className="text-2xl font-bold">Applications</h1>

      {newSecretKey && (
        <div className="rounded-xl border border-emerald-700 bg-emerald-950/60 p-4">
          <div className="text-sm font-semibold text-emerald-300">
            Save this API key now — it will not be shown again:
          </div>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 rounded bg-slate-950 px-3 py-2 text-xs text-emerald-200 break-all">
              {newSecretKey}
            </code>
            <button
              onClick={() => {
                navigator.clipboard.writeText(newSecretKey);
                pushToast("Copied to clipboard", "success");
              }}
              className="rounded-lg border border-emerald-700 p-2 text-emerald-300 hover:bg-emerald-900/40"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-4"
      >
        <input
          required
          placeholder="Application Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <input
          placeholder="Description (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <input
          type="number"
          min={1}
          placeholder="RPM limit (optional)"
          value={rpmLimit}
          onChange={(e) => setRpmLimit(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <button
          type="submit"
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" /> Create Application
        </button>
      </form>

      {loading ? (
        <div className="text-sm text-slate-400">Loading applications...</div>
      ) : apps.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          No applications registered yet.
        </div>
      ) : (
        <div className="space-y-4">
          {apps.map((app) => (
            <div
              key={app.id}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-semibold">{app.name}</h3>
                    <StatusBadge status={app.is_active ? "active" : "disabled"} />
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {app.total_requests} requests · {app.total_tokens.toLocaleString()} tokens
                    {app.rpm_limit ? ` · RPM limit: ${app.rpm_limit}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openEdit(app)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800"
                  >
                    Limits
                  </button>
                  <button
                    onClick={() => generateKey(app.id)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800"
                  >
                    + Generate Key
                  </button>
                  <button
                    onClick={() => toggleApp(app)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800"
                  >
                    {app.is_active ? "Disable" : "Enable"}
                  </button>
                  <button
                    onClick={() => setDeleteTarget(app)}
                    className="rounded-lg border border-rose-800/60 p-1.5 text-rose-400 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                {app.keys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-950"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-medium">{k.label}</span>
                      <code className="text-slate-400">{k.key_prefix}...</code>
                      <StatusBadge status={k.is_active ? "active" : "disabled"} />
                    </div>
                    {k.is_active && (
                      <button
                        onClick={() => revokeKey(app.id, k.id)}
                        className="text-rose-400 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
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

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveLimits}
            className="w-full max-w-lg space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-6"
          >
            <h3 className="text-lg font-semibold">Limits & Restrictions — {editTarget.name}</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span>RPM Limit</span>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editRpm}
                  onChange={(e) => setEditRpm(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span>RPD Limit</span>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editRpd}
                  onChange={(e) => setEditRpd(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span>TPD Limit</span>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editTpd}
                  onChange={(e) => setEditTpd(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span>Max Concurrent</span>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editConcurrent}
                  onChange={(e) => setEditConcurrent(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span>Allowed Providers (comma-separated names, empty = all)</span>
              <input
                placeholder="google, nvidia"
                value={editProviders}
                onChange={(e) => setEditProviders(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span>Allowed Models (comma-separated names/aliases, empty = all)</span>
              <input
                placeholder="fast-model, gemini-2.5-flash"
                value={editModels}
                onChange={(e) => setEditModels(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

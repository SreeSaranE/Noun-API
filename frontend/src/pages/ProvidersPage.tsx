import { FormEvent, useCallback, useEffect, useState } from "react";
import { FlaskConical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";

interface Provider {
  id: string;
  name: string;
  slug: string;
  adapter_type: string;
  base_url: string;
  key_selection_strategy: string;
  is_enabled: boolean;
  health_status: string;
}

interface ProviderKey {
  id: string;
  provider_id: string;
  label: string;
  key_hint: string;
  status: string;
  priority: number;
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  rate_limit_events: number;
  estimated_tokens: number;
}

export function ProvidersPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [keys, setKeys] = useState<ProviderKey[]>([]);
  const [pName, setPName] = useState("");
  const [pSlug, setPSlug] = useState("");
  const [pAdapter, setPAdapter] = useState<"gemini" | "nvidia_nim">("gemini");
  const [kProviderId, setKProviderId] = useState("");
  const [kLabel, setKLabel] = useState("");
  const [kSecret, setKSecret] = useState("");
  const [deleteKey, setDeleteKey] = useState<ProviderKey | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [pData, kData] = await Promise.all([
        apiRequest<Provider[]>("/api/admin/providers"),
        apiRequest<ProviderKey[]>("/api/admin/keys"),
      ]);
      setProviders(pData);
      setKeys(kData);
      if (pData.length > 0) {
        setKProviderId((prev) => prev || pData[0].id);
      }
    } catch (err: any) {
      pushToast(err.message || "Failed to load providers", "error");
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function createProvider(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({ name: pName, slug: pSlug, adapter_type: pAdapter }),
      });
      setPName("");
      setPSlug("");
      pushToast("Provider added", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function addKey(e: FormEvent) {
    e.preventDefault();
    if (!kProviderId) return;
    try {
      await apiRequest(`/api/admin/providers/${kProviderId}/keys`, {
        method: "POST",
        body: JSON.stringify({ label: kLabel, api_key: kSecret }),
      });
      setKLabel("");
      setKSecret("");
      pushToast("Upstream API key encrypted & saved", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function testKey(keyId: string) {
    try {
      const res = await apiRequest<{ valid: boolean; message: string }>(
        `/api/admin/keys/${keyId}/test`,
        { method: "POST" }
      );
      pushToast(res.message, res.valid ? "success" : "error");
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function resetKey(keyId: string) {
    try {
      await apiRequest(`/api/admin/keys/${keyId}/reset`, { method: "POST" });
      pushToast("Key status reset to active", "success");
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function confirmDeleteKey() {
    if (!deleteKey) return;
    try {
      await apiRequest(`/api/admin/keys/${deleteKey.id}`, { method: "DELETE" });
      pushToast("Key deleted", "info");
      setDeleteKey(null);
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Providers & API Keys</h1>

      <form
        onSubmit={createProvider}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-4"
      >
        <input
          required
          placeholder="Provider Name (e.g. Google AI)"
          value={pName}
          onChange={(e) => setPName(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <input
          required
          pattern="[a-z0-9-]+"
          title="Lowercase letters, numbers, and hyphens only (e.g. google-ai)"
          placeholder="Slug (e.g. google)"
          value={pSlug}
          onChange={(e) => setPSlug(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <select
          value={pAdapter}
          onChange={(e) => setPAdapter(e.target.value as "gemini" | "nvidia_nim")}
          className="rounded-lg border border-slate-300 bg-slate-950 px-3 py-2 text-sm dark:border-slate-700"
        >
          <option value="gemini">Google AI Studio (Gemini)</option>
          <option value="nvidia_nim">NVIDIA NIM</option>
        </select>
        <button
          type="submit"
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" /> Add Provider
        </button>
      </form>

      {providers.length > 0 && (
        <form
          onSubmit={addKey}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-4"
        >
          <select
            value={kProviderId}
            onChange={(e) => setKProviderId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-950 px-3 py-2 text-sm dark:border-slate-700"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.slug})
              </option>
            ))}
          </select>
          <input
            required
            placeholder="Key Label (e.g. Gemini Key 1)"
            value={kLabel}
            onChange={(e) => setKLabel(e.target.value)}
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
          />
          <input
            required
            type="password"
            placeholder="Upstream API Key"
            value={kSecret}
            onChange={(e) => setKSecret(e.target.value)}
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" /> Add Upstream Key
          </button>
        </form>
      )}

      <div className="space-y-4">
        {providers.map((provider) => {
          const pKeys = keys.filter((k) => k.provider_id === provider.id);
          return (
            <div
              key={provider.id}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <h3 className="text-lg font-semibold">{provider.name}</h3>
                  <code className="rounded bg-slate-800 px-2 py-0.5 text-xs">{provider.slug}</code>
                  <StatusBadge status={provider.health_status} />
                </div>
                <span className="text-xs text-slate-400">
                  Strategy: {provider.key_selection_strategy}
                </span>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Label</th>
                      <th className="py-2 pr-4">Masked Key</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Requests</th>
                      <th className="py-2 pr-4">Tokens</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {pKeys.map((k) => (
                      <tr key={k.id}>
                        <td className="py-2.5 pr-4 font-medium">{k.label}</td>
                        <td className="py-2.5 pr-4 font-mono text-slate-400">{k.key_hint}</td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge status={k.status} />
                        </td>
                        <td className="py-2.5 pr-4">
                          {k.total_requests} ({k.rate_limit_events} 429s)
                        </td>
                        <td className="py-2.5 pr-4">{k.estimated_tokens.toLocaleString()}</td>
                        <td className="py-2.5 text-right space-x-2">
                          <button
                            onClick={() => testKey(k.id)}
                            title="Test Key"
                            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 hover:bg-slate-800"
                          >
                            <FlaskConical className="h-3 w-3" /> Test
                          </button>
                          <button
                            onClick={() => resetKey(k.id)}
                            title="Reset Status"
                            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3 w-3" /> Reset
                          </button>
                          <button
                            onClick={() => setDeleteKey(k)}
                            title="Delete Key"
                            className="inline-flex items-center rounded border border-rose-800/60 p-1 text-rose-400 hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {pKeys.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-500">
                          No API keys added for this provider.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(deleteKey)}
        title="Delete Provider Key"
        description={`Remove "${deleteKey?.label}" (${deleteKey?.key_hint})?`}
        onConfirm={confirmDeleteKey}
        onCancel={() => setDeleteKey(null)}
      />
    </div>
  );
}

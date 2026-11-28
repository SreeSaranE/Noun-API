import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";

interface Provider {
  id: string;
  name: string;
  slug: string;
}

interface ModelItem {
  id: string;
  provider_id: string;
  upstream_name: string;
  alias: string | null;
  display_name: string;
  is_enabled: boolean;
  supports_streaming: boolean;
  supports_multimodal: boolean;
}

export function ModelsPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [providerId, setProviderId] = useState("");
  const [upstreamName, setUpstreamName] = useState("");
  const [alias, setAlias] = useState("");
  const [displayName, setDisplayName] = useState("");

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([
        apiRequest<Provider[]>("/api/admin/providers"),
        apiRequest<ModelItem[]>("/api/admin/models"),
      ]);
      setProviders(p);
      setModels(m);
      if (p.length > 0) setProviderId((prev) => prev || p[0].id);
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }, [pushToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest("/api/admin/models", {
        method: "POST",
        body: JSON.stringify({
          provider_id: providerId,
          upstream_name: upstreamName,
          alias: alias || null,
          display_name: displayName || upstreamName,
        }),
      });
      setUpstreamName("");
      setAlias("");
      setDisplayName("");
      pushToast("Model added", "success");
      load();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function toggleModel(m: ModelItem) {
    await apiRequest(`/api/admin/models/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !m.is_enabled }),
    });
    load();
  }

  async function deleteModel(id: string) {
    await apiRequest(`/api/admin/models/${id}`, { method: "DELETE" });
    pushToast("Model deleted", "info");
    load();
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Models</h1>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-5"
      >
        <select
          value={providerId}
          onChange={(e) => setProviderId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-slate-950 px-3 py-2 text-sm dark:border-slate-700"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          required
          placeholder="Upstream Model (e.g. gemini-2.5-flash)"
          value={upstreamName}
          onChange={(e) => setUpstreamName(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <input
          placeholder="Alias (e.g. fast-model)"
          value={alias}
          onChange={(e) => setAlias(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <input
          placeholder="Display Name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"
        />
        <button
          type="submit"
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" /> Register Model
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs text-slate-400">
            <tr>
              <th className="p-3">Display Name</th>
              <th className="p-3">Provider</th>
              <th className="p-3">Upstream</th>
              <th className="p-3">Alias</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {models.map((m) => (
              <tr key={m.id}>
                <td className="p-3 font-medium">{m.display_name}</td>
                <td className="p-3 text-slate-400">{provMap[m.provider_id] || m.provider_id}</td>
                <td className="p-3 font-mono text-xs">{m.upstream_name}</td>
                <td className="p-3 font-mono text-xs text-indigo-400">{m.alias || "—"}</td>
                <td className="p-3">
                  <StatusBadge status={m.is_enabled ? "enabled" : "disabled"} />
                </td>
                <td className="p-3 text-right space-x-2">
                  <button
                    onClick={() => toggleModel(m)}
                    className="rounded border border-slate-700 px-2.5 py-1 text-xs hover:bg-slate-800"
                  >
                    {m.is_enabled ? "Disable" : "Enable"}
                  </button>
                  <button
                    onClick={() => deleteModel(m.id)}
                    className="rounded border border-rose-800/60 p-1 text-rose-400 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

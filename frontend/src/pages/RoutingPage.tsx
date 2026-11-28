import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { useToast } from "../context/ToastContext";

interface Provider {
  id: string;
  name: string;
}

interface Policy {
  id: string;
  name: string;
  model_pattern: string;
  primary_provider_id: string;
  max_retries: number;
  timeout_seconds: number;
  is_enabled: boolean;
}

export function RoutingPage() {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [name, setName] = useState("");
  const [pattern, setPattern] = useState("");
  const [primaryId, setPrimaryId] = useState("");
  const [maxRetries, setMaxRetries] = useState(3);

  const load = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([
        apiRequest<Provider[]>("/api/admin/providers"),
        apiRequest<Policy[]>("/api/admin/routing"),
      ]);
      setProviders(p);
      setPolicies(r);
      if (p.length > 0) setPrimaryId((prev) => prev || p[0].id);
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
      await apiRequest("/api/admin/routing", {
        method: "POST",
        body: JSON.stringify({
          name,
          model_pattern: pattern,
          primary_provider_id: primaryId,
          max_retries: maxRetries,
        }),
      });
      setName("");
      setPattern("");
      pushToast("Routing policy created", "success");
      load();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function deletePolicy(id: string) {
    await apiRequest(`/api/admin/routing/${id}`, { method: "DELETE" });
    pushToast("Policy deleted", "info");
    load();
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Routing Policies</h1>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-5"
      >
        <input
          required
          placeholder="Policy Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-lg border border-slate-700 bg-transparent px-3 py-2 text-sm"
        />
        <input
          required
          placeholder="Model Pattern (e.g. gemini-*)"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          className="rounded-lg border border-slate-700 bg-transparent px-3 py-2 text-sm"
        />
        <select
          value={primaryId}
          onChange={(e) => setPrimaryId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={0}
          max={10}
          value={maxRetries}
          onChange={(e) => setMaxRetries(Number(e.target.value))}
          className="rounded-lg border border-slate-700 bg-transparent px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" /> Add Policy
        </button>
      </form>

      <div className="space-y-3">
        {policies.map((p) => (
          <div
            key={p.id}
            className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm"
          >
            <div>
              <div className="font-semibold">{p.name}</div>
              <div className="text-xs text-slate-400">
                Pattern: <code>{p.model_pattern}</code> → {provMap[p.primary_provider_id] || p.primary_provider_id} · Max retries: {p.max_retries}
              </div>
            </div>
            <button
              onClick={() => deletePolicy(p.id)}
              className="rounded border border-rose-800/60 p-1.5 text-rose-400 hover:bg-rose-950/50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input, Select } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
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
  const [deleteTarget, setDeleteTarget] = useState<Policy | null>(null);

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

  async function confirmDeletePolicy() {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/admin/routing/${deleteTarget.id}`, { method: "DELETE" });
      pushToast("Policy deleted", "info");
      setDeleteTarget(null);
      load();
    } catch (err: any) {
      pushToast(err.message || "Failed to delete policy", "error");
    }
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Routing Policies"
        subtitle="Route model patterns to primary providers with retry budgets."
      />

      <Card className="p-4">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <Input
            required
            placeholder="Policy Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            required
            placeholder="Model Pattern (e.g. gemini-*)"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
          />
          <Select
            value={primaryId}
            onChange={(e) => setPrimaryId(e.target.value)}
            disabled={providers.length === 0}
          >
            {providers.length === 0 && <option value="">No providers available</option>}
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Input
            type="number"
            min={0}
            max={10}
            value={maxRetries}
            onChange={(e) => setMaxRetries(Number(e.target.value))}
          />
          <Button type="submit" disabled={!primaryId || providers.length === 0}>
            <Plus className="h-4 w-4" /> Add Policy
          </Button>
        </form>
      </Card>

      {policies.length === 0 ? (
        <EmptyState
          title="No routing policies"
          description="Create a pattern policy above to customize provider routing and retry limits."
        />
      ) : (
        <Card className="divide-y divide-[var(--separator)]">
          {policies.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-4 p-4 text-[14px]"
            >
              <div>
                <div className="font-semibold text-[var(--text)]">{p.name}</div>
                <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Pattern: <code className="text-[var(--accent)]">{p.model_pattern}</code> →{" "}
                  {provMap[p.primary_provider_id] || p.primary_provider_id} · Max retries:{" "}
                  {p.max_retries}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDeleteTarget(p)}
                className="text-[var(--danger)] hover:bg-rose-500/10"
                aria-label="Delete policy"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Routing Policy"
        description={`Delete routing policy "${deleteTarget?.name}"?`}
        onConfirm={confirmDeletePolicy}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input, Select } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/Table";
import { useToast } from "../context/ToastContext";

interface Provider {
  id: string;
  name: string;
}

interface ModelItem {
  id: string;
  provider_id: string;
  upstream_name: string;
  alias: string | null;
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
  const [deleteTarget, setDeleteTarget] = useState<ModelItem | null>(null);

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
        }),
      });
      setUpstreamName("");
      setAlias("");
      pushToast("Model added", "success");
      load();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  async function toggleModel(m: ModelItem) {
    try {
      await apiRequest(`/api/admin/models/${m.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: !m.is_enabled }),
      });
      load();
    } catch (err: any) {
      pushToast(err.message || "Failed to update model", "error");
    }
  }

  async function confirmDeleteModel() {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/admin/models/${deleteTarget.id}`, { method: "DELETE" });
      pushToast("Model deleted", "info");
      setDeleteTarget(null);
      load();
    } catch (err: any) {
      pushToast(err.message || "Failed to delete model", "error");
    }
  }

  const provMap = Object.fromEntries(providers.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Models"
        subtitle="Map upstream provider models to clean aliases for client apps."
      />

      <Card className="p-4">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Select
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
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
            required
            placeholder="Upstream Model (e.g. gemini-2.5-flash)"
            value={upstreamName}
            onChange={(e) => setUpstreamName(e.target.value)}
          />
          <Input
            placeholder="Alias / Display Name (e.g. fast-model)"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button type="submit" disabled={!providerId || providers.length === 0}>
            <Plus className="h-4 w-4" /> Register Model
          </Button>
        </form>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Alias</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead>Upstream</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {models.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">
                  {m.alias ? (
                    <span className="font-mono text-[13px] text-[var(--accent)]">
                      {m.alias}
                    </span>
                  ) : (
                    m.upstream_name
                  )}
                </TableCell>
                <TableCell className="text-[var(--text-secondary)]">
                  {provMap[m.provider_id] || m.provider_id}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-[var(--text-secondary)]">
                  {m.upstream_name}
                </TableCell>
                <TableCell>
                  <StatusBadge status={m.is_enabled ? "enabled" : "disabled"} />
                </TableCell>
                <TableCell className="text-right">
                  <div className="inline-flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => toggleModel(m)}
                    >
                      {m.is_enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(m)}
                      className="text-[var(--danger)] hover:bg-rose-500/10"
                      aria-label="Delete model"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {models.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={5}
                  className="p-8 text-center text-[var(--text-secondary)]"
                >
                  No models registered yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Model"
        description={`Delete model "${deleteTarget?.alias || deleteTarget?.upstream_name}"?`}
        onConfirm={confirmDeleteModel}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

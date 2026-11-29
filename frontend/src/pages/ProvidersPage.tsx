import { FormEvent, useCallback, useEffect, useState } from "react";
import { FlaskConical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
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
  const [pAdapter, setPAdapter] = useState<"gemini" | "nvidia_nim">("gemini");
  const [kProviderId, setKProviderId] = useState("");
  const [kLabel, setKLabel] = useState("");
  const [kSecret, setKSecret] = useState("");
  const [deleteKey, setDeleteKey] = useState<ProviderKey | null>(null);
  const [deleteProviderTarget, setDeleteProviderTarget] = useState<Provider | null>(null);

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
        body: JSON.stringify({ name: pName, adapter_type: pAdapter }),
      });
      setPName("");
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

  async function confirmDeleteProvider() {
    if (!deleteProviderTarget) return;
    try {
      await apiRequest(`/api/admin/providers/${deleteProviderTarget.id}`, {
        method: "DELETE",
      });
      pushToast("Provider deleted", "info");
      if (kProviderId === deleteProviderTarget.id) {
        setKProviderId("");
      }
      setDeleteProviderTarget(null);
      loadData();
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Providers & API Keys"
        subtitle="Configure upstream AI providers and encrypted API key pools."
      />

      <Card className="p-4">
        <form onSubmit={createProvider} className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            required
            placeholder="Provider Name (e.g. Google AI)"
            value={pName}
            onChange={(e) => setPName(e.target.value)}
          />
          <Select
            value={pAdapter}
            onChange={(e) => setPAdapter(e.target.value as "gemini" | "nvidia_nim")}
          >
            <option value="gemini">Google AI Studio (Gemini)</option>
            <option value="nvidia_nim">NVIDIA NIM</option>
          </Select>
          <Button type="submit">
            <Plus className="h-4 w-4" /> Add Provider
          </Button>
        </form>
      </Card>

      {providers.length > 0 && (
        <Card className="p-4">
          <form onSubmit={addKey} className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <Select
              value={kProviderId}
              onChange={(e) => setKProviderId(e.target.value)}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Input
              required
              placeholder="Key Label (e.g. Gemini Key 1)"
              value={kLabel}
              onChange={(e) => setKLabel(e.target.value)}
            />
            <Input
              required
              type="password"
              placeholder="Upstream API Key"
              value={kSecret}
              onChange={(e) => setKSecret(e.target.value)}
            />
            <Button type="submit">
              <Plus className="h-4 w-4" /> Add Upstream Key
            </Button>
          </form>
        </Card>
      )}

      {providers.length === 0 ? (
        <EmptyState
          title="No providers configured"
          description="Add a provider above to start storing encrypted upstream API keys."
        />
      ) : (
        <div className="space-y-4">
          {providers.map((provider) => {
            const pKeys = keys.filter((k) => k.provider_id === provider.id);
            return (
              <Card key={provider.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <h3 className="text-[18px] font-semibold text-[var(--text)]">
                      {provider.name}
                    </h3>
                    <StatusBadge status={provider.health_status} />
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] text-[var(--text-secondary)]">
                      Strategy: {provider.key_selection_strategy}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteProviderTarget(provider)}
                      className="text-[var(--danger)] hover:bg-rose-500/10"
                      title="Delete provider"
                      aria-label={`Delete ${provider.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="mt-4">
                  <Table className="text-[13px]">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-0">Label</TableHead>
                        <TableHead>Masked Key</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Requests</TableHead>
                        <TableHead>Tokens</TableHead>
                        <TableHead className="pr-0 text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pKeys.map((k) => (
                        <TableRow key={k.id}>
                          <TableCell className="pl-0 font-medium">{k.label}</TableCell>
                          <TableCell className="font-mono text-[12px] text-[var(--text-secondary)]">
                            {k.key_hint}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={k.status} />
                          </TableCell>
                          <TableCell className="text-[var(--text-secondary)]">
                            {k.successful_requests}/{k.total_requests}
                          </TableCell>
                          <TableCell className="text-[var(--text-secondary)]">
                            {k.estimated_tokens.toLocaleString()}
                          </TableCell>
                          <TableCell className="pr-0 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => testKey(k.id)}
                                title="Test key"
                              >
                                <FlaskConical className="h-3.5 w-3.5" /> Test
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => resetKey(k.id)}
                                title="Reset key status"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reset
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteKey(k)}
                                className="text-[var(--danger)] hover:bg-rose-500/10"
                                title="Delete key"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                      {pKeys.length === 0 && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell
                            colSpan={6}
                            className="py-4 text-center text-[var(--text-secondary)]"
                          >
                            No keys registered for this provider yet.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteKey)}
        title="Delete Upstream Key"
        description={`Delete key "${deleteKey?.label}"? Active gateway traffic using this key will fail over to remaining keys.`}
        onConfirm={confirmDeleteKey}
        onCancel={() => setDeleteKey(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteProviderTarget)}
        title="Delete Provider"
        description={`Delete provider "${deleteProviderTarget?.name}" and all its upstream keys and models?`}
        onConfirm={confirmDeleteProvider}
        onCancel={() => setDeleteProviderTarget(null)}
      />
    </div>
  );
}

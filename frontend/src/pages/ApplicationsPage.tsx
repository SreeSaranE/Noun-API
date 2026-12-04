import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import { cachedApiRequest, invalidateApiCache } from "../api/cache";
import { apiRequest } from "../api/client";
import type { ApplicationItem } from "../api/types";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { FieldLabel, Input } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { StatusDot } from "../components/ui/StatusDot";
import { useToast } from "../context/ToastContext";
import { formatCompact, formatKeyTimestamp, summarizeAppLimits } from "../utils/format";
import { getErrorMessage, parseOptionalPositiveInt } from "../utils/validation";

export function ApplicationsPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">(
    "all"
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rpmLimit, setRpmLimit] = useState("");
  const [rpmError, setRpmError] = useState("");
  const [creating, setCreating] = useState(false);

  const loadApps = useCallback(
    async (force = false) => {
      setLoadError(null);
      try {
        const data = await cachedApiRequest<ApplicationItem[]>(
          "/api/admin/applications",
          { force }
        );
        setApps(data);
      } catch (err) {
        const message = getErrorMessage(err, "Failed to load applications");
        setLoadError(message);
        pushToast(message, "error");
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  function openCreateModal() {
    setName("");
    setDescription("");
    setRpmLimit("");
    setRpmError("");
    setCreateOpen(true);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const parsedRpm = parseOptionalPositiveInt(rpmLimit, "RPM limit");
    if (parsedRpm.error) {
      setRpmError(parsedRpm.error);
      return;
    }

    setCreating(true);
    try {
      const created = await apiRequest<
        ApplicationItem & { generated_api_key: string }
      >("/api/admin/applications", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          rpm_limit: parsedRpm.value,
          initial_key_label: formatKeyTimestamp(),
        }),
      });
      invalidateApiCache("/api/admin/applications");
      invalidateApiCache("/api/admin/analytics");
      setCreateOpen(false);
      pushToast("Application created", "success");
      navigate(`/applications/${created.id}`, {
        state: {
          generatedApiKey: created.generated_api_key,
          generatedKeyId: created.keys[0]?.id ?? null,
        },
      });
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to create application"), "error");
    } finally {
      setCreating(false);
    }
  }

  const activeCount = useMemo(
    () => apps.filter((a) => a.is_active).length,
    [apps]
  );
  const totalKeys = useMemo(
    () => apps.reduce((sum, a) => sum + a.keys.length, 0),
    [apps]
  );
  const totalReqs = useMemo(
    () => apps.reduce((sum, a) => sum + a.total_requests, 0),
    [apps]
  );
  const hasMixedStatus = activeCount > 0 && activeCount < apps.length;

  const filteredApps = useMemo(() => {
    if (statusFilter === "active") return apps.filter((a) => a.is_active);
    if (statusFilter === "disabled") return apps.filter((a) => !a.is_active);
    return apps;
  }, [apps, statusFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        chips={
          !loading && apps.length > 0 ? (
            <>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {activeCount} active
              </span>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {totalKeys} {totalKeys === 1 ? "key" : "keys"}
              </span>
              <span className="rounded-lg bg-[var(--pill)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)]">
                {formatCompact(totalReqs)} reqs
              </span>
            </>
          ) : undefined
        }
        actions={
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" /> New
          </Button>
        }
      />

      {!loading && !loadError && hasMixedStatus && (
        <SegmentedControl
          ariaLabel="Filter applications by status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All", count: apps.length },
            { value: "active", label: "Active", count: activeCount },
            {
              value: "disabled",
              label: "Disabled",
              count: apps.length - activeCount,
            },
          ]}
        />
      )}

      {loading ? (
        <SkeletonListCard rows={4} />
      ) : loadError && apps.length === 0 ? (
        <SectionError message={loadError} onRetry={() => loadApps(true)} />
      ) : apps.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Create an application to generate an am_ client API key and configure rate limits."
          action={
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" /> Create Application
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredApps.map((app) => {
            const activeKeys = app.keys.filter((k) => k.is_active).length;
            return (
              <Link
                key={app.id}
                to={`/applications/${app.id}`}
                className="block rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Card
                  variant="surface"
                  className="flex h-full flex-col justify-between gap-3 p-4 transition hover:opacity-90"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <StatusDot
                          tone={app.is_active ? "success" : "neutral"}
                        />
                        <h3 className="truncate text-[16px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                          {app.name}
                        </h3>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                          {activeKeys} {activeKeys === 1 ? "key" : "keys"}
                        </span>
                        <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
                      </div>
                    </div>
                    {app.description && (
                      <p className="ml-4 line-clamp-2 text-[13px] text-[var(--text-secondary)]">
                        {app.description}
                      </p>
                    )}
                  </div>

                  <div className="ml-4 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      {formatCompact(app.total_requests)} reqs ·{" "}
                      {formatCompact(app.total_tokens)} tok
                    </span>
                    <span className="font-medium text-[var(--text-tertiary)]">
                      {summarizeAppLimits(app)}
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Application"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <FieldLabel htmlFor="new-app-name" className="mb-1.5">
              Application Name
            </FieldLabel>
            <Input
              id="new-app-name"
              required
              placeholder="e.g. Production Web App"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="new-app-desc" className="mb-1.5">
              Description (optional)
            </FieldLabel>
            <Input
              id="new-app-desc"
              placeholder="What uses this key?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="new-app-rpm" className="mb-1.5">
              RPM Limit (optional)
            </FieldLabel>
            <Input
              id="new-app-rpm"
              inputMode="numeric"
              placeholder="Unlimited"
              value={rpmLimit}
              error={rpmError}
              onChange={(e) => {
                setRpmLimit(e.target.value);
                if (rpmError) setRpmError("");
              }}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={creating}
              disabled={!name.trim()}
            >
              Create
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from "react";
import { clearApiCache } from "../api/cache";
import {
  DEFAULT_BACKEND_URL,
  apiRequest,
  checkBackendAvailable,
  getBackendUrl,
  setBackendUrl as persistBackendUrl,
} from "../api/client";
import type { GlobalSettings } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { BlockLabel } from "../components/ui/BlockLabel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { FieldLabel, Input } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { SectionError, SkeletonListCard } from "../components/ui/Skeleton";
import { Switch } from "../components/ui/Switch";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getErrorMessage, validateServerUrl } from "../utils/validation";

const DEFAULT_SETTINGS: GlobalSettings = {
  log_request_content: false,
  gateway_max_retries: 3,
  gateway_default_timeout_seconds: 60,
  gateway_default_cooldown_seconds: 60,
};

function parseIntInRange(
  raw: string,
  fieldName: string,
  min: number,
  max: number
): { value: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return {
      value: 0,
      error: `${fieldName} must be a whole number between ${min} and ${max}`,
    };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return {
      value: 0,
      error: `${fieldName} must be between ${min} and ${max}`,
    };
  }
  return { value: parsed };
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { pushToast } = useToast();

  const [savedSettings, setSavedSettings] =
    useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [maxRetries, setMaxRetries] = useState("3");
  const [timeoutSec, setTimeoutSec] = useState("60");
  const [cooldownSec, setCooldownSec] = useState("60");
  const [fieldErrors, setFieldErrors] = useState<{
    retries?: string;
    timeout?: string;
    cooldown?: string;
  }>({});

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [serverUrl, setServerUrl] = useState(() => getBackendUrl());
  const [serverError, setServerError] = useState("");
  const [savingServer, setSavingServer] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const syncFormFromSettings = useCallback((data: GlobalSettings) => {
    setSavedSettings(data);
    setMaxRetries(String(data.gateway_max_retries));
    setTimeoutSec(String(data.gateway_default_timeout_seconds));
    setCooldownSec(String(data.gateway_default_cooldown_seconds));
    setFieldErrors({});
  }, []);

  const loadSettings = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiRequest<GlobalSettings>("/api/admin/settings");
      syncFormFromSettings(data);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to load settings");
      setLoadError(message);
      pushToast(message, "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast, syncFormFromSettings]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function toggleLogContent(next: boolean) {
    const previous = savedSettings;
    const optimistic = { ...savedSettings, log_request_content: next };
    setSavedSettings(optimistic);
    try {
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(optimistic),
      });
      setSavedSettings(updated);
      pushToast(
        next
          ? "Request content logging enabled"
          : "Request content logging disabled",
        "success"
      );
    } catch (err) {
      setSavedSettings(previous);
      pushToast(getErrorMessage(err, "Failed to update setting"), "error");
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    const pRetries = parseIntInRange(maxRetries, "Default max retries", 0, 10);
    const pTimeout = parseIntInRange(timeoutSec, "Timeout", 1, 300);
    const pCooldown = parseIntInRange(cooldownSec, "429 cooldown", 5, 3600);

    if (pRetries.error || pTimeout.error || pCooldown.error) {
      setFieldErrors({
        retries: pRetries.error,
        timeout: pTimeout.error,
        cooldown: pCooldown.error,
      });
      return;
    }

    setSaving(true);
    try {
      const payload: GlobalSettings = {
        log_request_content: savedSettings.log_request_content,
        gateway_max_retries: pRetries.value,
        gateway_default_timeout_seconds: pTimeout.value,
        gateway_default_cooldown_seconds: pCooldown.value,
      };
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      syncFormFromSettings(updated);
      pushToast("Defaults saved", "success");
    } catch (err) {
      pushToast(getErrorMessage(err, "Failed to save settings"), "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveServer(e: FormEvent) {
    e.preventDefault();
    setServerError("");
    const validated = validateServerUrl(serverUrl);
    if (!validated.url) {
      setServerError(validated.error || "Enter a valid https:// server URL.");
      return;
    }

    const currentUrl = getBackendUrl();
    if (validated.url === currentUrl) {
      pushToast("Server URL is unchanged", "info");
      return;
    }

    setSavingServer(true);
    try {
      const available = await checkBackendAvailable(validated.url);
      if (!available) {
        setServerError("Server is unreachable. Check the URL and try again.");
        pushToast("Server is unreachable", "error");
        return;
      }
      persistBackendUrl(validated.url);
      setServerUrl(validated.url);
      clearApiCache();
      logout();
      pushToast("Server URL updated. Sign in to the new server.", "info");
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to update server URL");
      setServerError(msg);
      pushToast(msg, "error");
    } finally {
      setSavingServer(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Settings" />

      <div className="space-y-3">
        <BlockLabel>Gateway</BlockLabel>

        {loading ? (
          <SkeletonListCard rows={3} />
        ) : loadError ? (
          <SectionError message={loadError} onRetry={loadSettings} />
        ) : (
          <div className="space-y-4">
            <Card
              variant="bordered"
              className="flex items-center justify-between gap-4 p-4"
            >
              <div>
                <div className="text-[15px] font-semibold text-[var(--text)]">
                  Log request content
                </div>
                <div className="text-[13px] text-[var(--text-secondary)]">
                  Store request and response JSON in logs
                </div>
              </div>
              <Switch
                checked={savedSettings.log_request_content}
                onChange={toggleLogContent}
                ariaLabel="Log request content"
              />
            </Card>

            <Card variant="surface" className="p-5">
              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="settings-max-retries" className="mb-1.5">
                    Default Max Retries (0–10)
                  </FieldLabel>
                  <Input
                    id="settings-max-retries"
                    inputMode="numeric"
                    className="bg-[var(--card)]"
                    value={maxRetries}
                    error={fieldErrors.retries}
                    onChange={(e) => {
                      setMaxRetries(e.target.value);
                      if (fieldErrors.retries)
                        setFieldErrors((prev) => ({
                          ...prev,
                          retries: undefined,
                        }));
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="settings-timeout" className="mb-1.5">
                      Timeout (sec, 1–300)
                    </FieldLabel>
                    <Input
                      id="settings-timeout"
                      inputMode="numeric"
                      className="bg-[var(--card)]"
                      value={timeoutSec}
                      error={fieldErrors.timeout}
                      onChange={(e) => {
                        setTimeoutSec(e.target.value);
                        if (fieldErrors.timeout)
                          setFieldErrors((prev) => ({
                            ...prev,
                            timeout: undefined,
                          }));
                      }}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="settings-cooldown" className="mb-1.5">
                      429 Cooldown (sec, 5–3600)
                    </FieldLabel>
                    <Input
                      id="settings-cooldown"
                      inputMode="numeric"
                      className="bg-[var(--card)]"
                      value={cooldownSec}
                      error={fieldErrors.cooldown}
                      onChange={(e) => {
                        setCooldownSec(e.target.value);
                        if (fieldErrors.cooldown)
                          setFieldErrors((prev) => ({
                            ...prev,
                            cooldown: undefined,
                          }));
                      }}
                    />
                  </div>
                </div>

                <Button type="submit" loading={saving}>
                  Save Defaults
                </Button>
              </form>
            </Card>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <BlockLabel>Account</BlockLabel>

        <Card variant="bordered" className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-4 text-[14px]">
            <span className="text-[var(--text-secondary)]">Signed in as</span>
            <span className="truncate font-medium text-[var(--text)]">
              {user?.email}
            </span>
          </div>

          <form
            onSubmit={handleSaveServer}
            className="space-y-3 border-t border-[var(--separator)] pt-4"
          >
            <div>
              <FieldLabel htmlFor="settings-server-url" className="mb-1.5">
                Server
              </FieldLabel>
              <Input
                id="settings-server-url"
                type="url"
                required
                value={serverUrl}
                error={serverError}
                placeholder={DEFAULT_BACKEND_URL}
                onChange={(e) => {
                  setServerUrl(e.target.value);
                  if (serverError) setServerError("");
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                loading={savingServer}
              >
                Verify & Save URL
              </Button>
              {serverUrl !== DEFAULT_BACKEND_URL && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setServerUrl(DEFAULT_BACKEND_URL);
                    setServerError("");
                  }}
                >
                  Reset to Default
                </Button>
              )}
            </div>
          </form>

          <div className="border-t border-[var(--separator)] pt-4">
            <Button
              variant="danger"
              className="w-full"
              onClick={() => setConfirmLogout(true)}
            >
              Sign Out
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="Sign Out"
        description="Sign out of the Noun API admin console?"
        confirmLabel="Sign Out"
        onConfirm={() => {
          setConfirmLogout(false);
          logout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </div>
  );
}

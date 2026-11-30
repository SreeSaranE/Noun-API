import { FormEvent, useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { FieldLabel, Input } from "../components/ui/Input";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../context/ToastContext";

interface GlobalSettings {
  log_request_content: boolean;
  gateway_max_retries: number;
  gateway_default_timeout_seconds: number;
  gateway_default_cooldown_seconds: number;
}

export function SettingsPage() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<GlobalSettings>({
    log_request_content: false,
    gateway_max_retries: 3,
    gateway_default_timeout_seconds: 60,
    gateway_default_cooldown_seconds: 60,
  });

  useEffect(() => {
    apiRequest<GlobalSettings>("/api/admin/settings")
      .then(setSettings)
      .catch((err) => pushToast(err.message, "error"));
  }, [pushToast]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    try {
      const updated = await apiRequest<GlobalSettings>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      pushToast("Settings saved", "success");
    } catch (err: any) {
      pushToast(err.message, "error");
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Global gateway defaults for logging, retries, timeouts, and cooldowns."
      />

      <Card className="p-6">
        <form onSubmit={handleSave} className="space-y-5">
          <label className="flex cursor-pointer items-center justify-between gap-4 border-b border-[var(--separator)] pb-4">
            <div>
              <div className="text-[15px] font-medium text-[var(--text)]">
                Log Request & Response Content
              </div>
              <div className="text-[13px] text-[var(--text-secondary)]">
                Disabled by default. Enable only for debugging non-sensitive traffic.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.log_request_content}
              onChange={(e) =>
                setSettings({ ...settings, log_request_content: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <div>
            <FieldLabel className="mb-1.5">Default Max Retries</FieldLabel>
            <Input
              type="number"
              min={0}
              max={10}
              value={settings.gateway_max_retries}
              onChange={(e) =>
                setSettings({ ...settings, gateway_max_retries: Number(e.target.value) })
              }
            />
          </div>

          <div>
            <FieldLabel className="mb-1.5">Gateway Timeout (seconds)</FieldLabel>
            <Input
              type="number"
              min={1}
              max={300}
              value={settings.gateway_default_timeout_seconds}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  gateway_default_timeout_seconds: Number(e.target.value),
                })
              }
            />
          </div>

          <div>
            <FieldLabel className="mb-1.5">Default 429 Cooldown (seconds)</FieldLabel>
            <Input
              type="number"
              min={5}
              max={3600}
              value={settings.gateway_default_cooldown_seconds}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  gateway_default_cooldown_seconds: Number(e.target.value),
                })
              }
            />
          </div>

          <Button type="submit">Save Settings</Button>
        </form>
      </Card>
    </div>
  );
}

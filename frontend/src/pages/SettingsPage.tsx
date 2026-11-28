import { FormEvent, useEffect, useState } from "react";
import { apiRequest } from "../api/client";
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
    <div className="space-y-6 max-w-2xl">
      <h1 className="text-2xl font-bold">Settings</h1>

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <label className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium">Log Request & Response Content</div>
            <div className="text-xs text-slate-400">
              Disabled by default. Enable only for debugging non-sensitive traffic.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.log_request_content}
            onChange={(e) =>
              setSettings({ ...settings, log_request_content: e.target.checked })
            }
            className="h-4 w-4"
          />
        </label>

        <div>
          <label className="block text-sm font-medium">Default Max Retries</label>
          <input
            type="number"
            min={0}
            max={10}
            value={settings.gateway_max_retries}
            onChange={(e) =>
              setSettings({ ...settings, gateway_max_retries: Number(e.target.value) })
            }
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Gateway Timeout (seconds)</label>
          <input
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
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Default 429 Cooldown (seconds)</label>
          <input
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
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
        >
          Save Settings
        </button>
      </form>
    </div>
  );
}

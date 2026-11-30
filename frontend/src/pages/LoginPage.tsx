import { FormEvent, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  checkBackendAvailable,
  getBackendUrl,
  setBackendUrl as persistBackendUrl,
} from "../api/client";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { FieldLabel, Input } from "../components/ui/Input";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";

export function LoginPage() {
  const { setupRequired, login, setup, refreshStatus } = useAuth();
  const { dark, toggleTheme } = useTheme();
  const { pushToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showBackendUrlInput, setShowBackendUrlInput] = useState(false);
  const [backendUrl, setBackendUrl] = useState(() => getBackendUrl());
  const [urlError, setUrlError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setUrlError("");
    try {
      const targetUrl = (showBackendUrlInput ? backendUrl : getBackendUrl())
        .trim()
        .replace(/\/$/, "");

      if (!/^https?:\/\/.+/i.test(targetUrl)) {
        setShowBackendUrlInput(true);
        setUrlError("Enter a valid http:// or https:// backend URL.");
        pushToast("Invalid backend URL", "error");
        return;
      }

      const available = await checkBackendAvailable(targetUrl);
      if (!available) {
        setShowBackendUrlInput(true);
        setBackendUrl(targetUrl);
        setUrlError("Backend server is unavailable. Please update the URL and try again.");
        pushToast("Backend URL is unavailable. Please update it.", "error");
        return;
      }

      if (targetUrl !== getBackendUrl()) {
        persistBackendUrl(targetUrl);
      }

      const needsSetup = await refreshStatus();

      if (needsSetup) {
        await setup(email, password);
        pushToast("Admin account created", "success");
      } else {
        await login(email, password);
        pushToast("Signed in", "success");
      }
    } catch (err: any) {
      pushToast(err.message || "Authentication failed", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[var(--grouped)] p-4 text-[var(--text)]">
      <button
        type="button"
        onClick={toggleTheme}
        className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--separator)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text)] transition"
      >
        {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        {dark ? "Light" : "Dark"}
      </button>

      <Card className="w-full max-w-md p-8">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Noun API"
            className="h-10 w-10 rounded-xl object-cover"
          />
          <h1 className="text-[28px] font-bold tracking-[-0.5px] text-[var(--text)]">
            Noun API
          </h1>
        </div>
        <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
          {setupRequired
            ? "Create the initial administrator account."
            : "Sign in to manage providers, keys, and applications."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <FieldLabel className="mb-1.5">Email</FieldLabel>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
            />
          </div>
          <div>
            <FieldLabel className="mb-1.5">Password</FieldLabel>
            <Input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          {showBackendUrlInput && (
            <div>
              <FieldLabel className="mb-1.5">Backend URL</FieldLabel>
              <Input
                type="url"
                required
                value={backendUrl}
                onChange={(e) => {
                  setBackendUrl(e.target.value);
                  if (urlError) setUrlError("");
                }}
                placeholder="https://api-manager-backend-z571.onrender.com"
              />
              {urlError && (
                <p className="mt-1 text-[12px] text-rose-500">{urlError}</p>
              )}
            </div>
          )}
          <Button type="submit" disabled={submitting} className="w-full">
            {submitting
              ? "Please wait..."
              : setupRequired
              ? "Create Admin Account"
              : "Sign In"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

import { FormEvent, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import {
  DEFAULT_BACKEND_URL,
  checkBackendAvailable,
  getBackendUrl,
  setBackendUrl as persistBackendUrl,
} from "../api/client";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { FieldLabel, Input } from "../components/ui/Input";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getErrorMessage, validateServerUrl } from "../utils/validation";

export function LoginPage() {
  const { setupRequired, login, setup, refreshStatus } = useAuth();
  const { pushToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showBackendUrlInput, setShowBackendUrlInput] = useState(false);
  const [backendUrl, setBackendUrl] = useState(() => getBackendUrl());
  const [urlError, setUrlError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setUrlError("");
    try {
      const rawUrl = showBackendUrlInput ? backendUrl : getBackendUrl();
      const validated = validateServerUrl(rawUrl);

      if (!validated.url) {
        setShowBackendUrlInput(true);
        setUrlError(validated.error || "Enter a valid https:// backend URL.");
        pushToast(validated.error || "Invalid backend URL", "error");
        return;
      }

      const targetUrl = validated.url;
      const available = await checkBackendAvailable(targetUrl);
      if (!available) {
        setShowBackendUrlInput(true);
        setBackendUrl(targetUrl);
        setUrlError(
          "Backend server is unavailable. Please update the URL and try again."
        );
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
    } catch (err) {
      pushToast(getErrorMessage(err, "Authentication failed"), "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[var(--background)] px-5 py-10 text-[var(--text)]">
      <div className="page-transition w-full max-w-[420px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <img
            src="/logo-transparent.png"
            alt="Noun API"
            className="h-[52px] w-[52px] object-contain"
          />
          <h1 className="mt-3 text-[30px] leading-[36px] font-semibold tracking-[-0.025em] text-[var(--text)]">
            Noun API
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            {setupRequired
              ? "Create your administrator account"
              : "Sign in to your gateway"}
          </p>
        </div>

        <Card variant="surface" className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {showBackendUrlInput && (
              <div>
                <FieldLabel htmlFor="login-server-url" className="mb-1.5">
                  Server URL
                </FieldLabel>
                <Input
                  id="login-server-url"
                  type="url"
                  required
                  value={backendUrl}
                  error={urlError}
                  className="bg-[var(--card)]"
                  onChange={(e) => {
                    setBackendUrl(e.target.value);
                    if (urlError) setUrlError("");
                  }}
                  placeholder={DEFAULT_BACKEND_URL}
                />
              </div>
            )}

            <div>
              <FieldLabel htmlFor="login-email" className="mb-1.5">
                Email
              </FieldLabel>
              <Input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                className="bg-[var(--card)]"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
              />
            </div>

            <div>
              <FieldLabel htmlFor="login-password" className="mb-1.5">
                Password
              </FieldLabel>
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={setupRequired ? "new-password" : "current-password"}
                className="bg-[var(--card)]"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                rightSlot={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                }
              />
            </div>

            <Button type="submit" loading={submitting} className="w-full">
              {submitting
                ? "Please wait..."
                : setupRequired
                ? "Create Admin Account"
                : "Sign In"}
            </Button>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => {
                  setShowBackendUrlInput((prev) => !prev);
                  setUrlError("");
                }}
                className="text-[13px] font-medium text-[var(--text-secondary)] transition hover:text-[var(--text)] cursor-pointer"
              >
                {showBackendUrlInput ? "Hide server URL" : "Change server"}
              </button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Check, Copy, Eye, EyeOff, X } from "lucide-react";
import { useToast } from "../context/ToastContext";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Button } from "./ui/Button";
import { StatusDot } from "./ui/StatusDot";

interface SecretKeyBannerProps {
  secretKey: string;
  onDismiss: () => void;
  title?: string;
  subtitle?: string;
}

function maskKey(key: string): string {
  const visiblePrefix = key.slice(0, Math.min(12, key.length));
  return `${visiblePrefix}${"•".repeat(24)}`;
}

export function SecretKeyBanner({
  secretKey,
  onDismiss,
  title = "Save API key now — shown once",
  subtitle = "For security, this full key is only shown upon creation. Copy and store it safely before leaving this page.",
}: SecretKeyBannerProps) {
  const { pushToast } = useToast();
  const [revealed, setRevealed] = useState(true);
  const { copiedKey, copy } = useCopyToClipboard<"key">();
  const copied = copiedKey === "key";

  async function handleCopy() {
    const ok = await copy(secretKey, "key");
    if (ok) {
      pushToast("API key copied to clipboard", "success");
    } else {
      pushToast("Failed to copy — select and copy manually", "error");
    }
  }

  return (
    <div
      role="status"
      className="rounded-[18px] border border-[var(--success)] bg-[var(--card)] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <StatusDot tone="success" className="mt-1.5" />
          <div>
            <p className="text-[14px] font-semibold text-[var(--text)]">
              {title}
            </p>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              {subtitle}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss secret key"
          className="rounded-lg p-1 text-[var(--text-secondary)] transition hover:bg-[var(--surface)] hover:text-[var(--text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="flex-1 select-all break-all rounded-lg bg-[var(--surface)] px-3 py-2 font-mono text-[13px] text-[var(--text)]">
          {revealed ? secretKey : maskKey(secretKey)}
        </code>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setRevealed((prev) => !prev)}
          aria-label={revealed ? "Hide API key" : "Reveal API key"}
        >
          {revealed ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              Hide
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              Reveal
            </>
          )}
        </Button>
        <Button variant="secondary" size="sm" onClick={handleCopy}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[var(--success)]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy Key
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

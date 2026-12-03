import React from "react";
import { Loader2 } from "lucide-react";

interface ActionPillProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: "default" | "danger" | "accent";
  loading?: boolean;
}

const TONE_CLASSES = {
  default: "text-[var(--text)] hover:opacity-80",
  danger: "text-[var(--danger)] hover:opacity-80",
  accent: "text-[var(--accent)] hover:opacity-80",
};

export function ActionPill({
  tone = "default",
  loading = false,
  disabled,
  className = "",
  type = "button",
  children,
  ...props
}: ActionPillProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-w-[56px] items-center justify-center gap-1.5 rounded-full bg-[var(--card)] px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${TONE_CLASSES[tone]} ${className}`}
      {...props}
    >
      {loading && (
        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />
      )}
      {children}
    </button>
  );
}

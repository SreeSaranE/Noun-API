export type StatusTone = "success" | "warning" | "danger" | "neutral";

const STATUS_TO_TONE: Record<string, StatusTone> = {
  active: "success",
  healthy: "success",
  success: "success",
  enabled: "success",
  rate_limited: "warning",
  cooldown: "warning",
  degraded: "warning",
  quota_exhausted: "warning",
  warning: "warning",
  invalid: "danger",
  error: "danger",
  unavailable: "danger",
  danger: "danger",
  disabled: "neutral",
  neutral: "neutral",
};

const TONE_COLOR: Record<StatusTone, string> = {
  success: "var(--success)",
  warning: "var(--warning)",
  danger: "var(--danger)",
  neutral: "var(--text-tertiary)",
};

interface StatusDotProps {
  status?: string;
  tone?: StatusTone;
  size?: "sm" | "md";
  className?: string;
}

export function StatusDot({
  status,
  tone,
  size = "md",
  className = "",
}: StatusDotProps) {
  const resolved: StatusTone =
    tone ?? (status ? STATUS_TO_TONE[status] ?? "neutral" : "neutral");
  const sizeClass = size === "sm" ? "h-1.5 w-1.5" : "h-2 w-2";

  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full ${sizeClass} ${className}`}
      style={{ backgroundColor: TONE_COLOR[resolved] }}
    />
  );
}

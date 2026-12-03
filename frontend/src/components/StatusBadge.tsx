const STYLES: Record<string, string> = {
  active: "border-[var(--success)] text-[var(--success)]",
  healthy: "border-[var(--success)] text-[var(--success)]",
  success: "border-[var(--success)] text-[var(--success)]",
  enabled: "border-[var(--success)] text-[var(--success)]",
  rate_limited: "border-[var(--warning)] text-[var(--warning)]",
  cooldown: "border-[var(--warning)] text-[var(--warning)]",
  degraded: "border-[var(--warning)] text-[var(--warning)]",
  quota_exhausted: "border-[var(--warning)] text-[var(--warning)]",
  invalid: "border-[var(--danger)] text-[var(--danger)]",
  error: "border-[var(--danger)] text-[var(--danger)]",
  unavailable: "border-[var(--danger)] text-[var(--danger)]",
  disabled: "border-[var(--separator)] text-[var(--text-secondary)]",
};

export function StatusBadge({ status }: { status: string }) {
  const cls =
    STYLES[status] || "border-[var(--separator)] text-[var(--text-secondary)]";
  return (
    <span
      className={`inline-flex items-center rounded-full border bg-[var(--card)] px-2.5 py-0.5 text-[12px] font-medium capitalize ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

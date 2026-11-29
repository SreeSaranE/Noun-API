const STYLES: Record<string, string> = {
  active:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  healthy:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  success:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  enabled:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  rate_limited:
    "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25",
  cooldown:
    "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25",
  degraded:
    "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25",
  quota_exhausted:
    "bg-orange-500/12 text-orange-700 dark:text-orange-400 border-orange-500/25",
  invalid:
    "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25",
  error:
    "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25",
  unavailable:
    "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25",
  disabled:
    "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--separator)]",
};

export function StatusBadge({ status }: { status: string }) {
  const cls =
    STYLES[status] ||
    "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--separator)]";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium capitalize ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

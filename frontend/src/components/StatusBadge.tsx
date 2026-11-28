const STYLES: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  healthy: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  success: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  enabled: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  rate_limited: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  cooldown: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  degraded: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  quota_exhausted: "bg-orange-500/15 text-orange-400 border-orange-500/30",
  invalid: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  error: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  unavailable: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  disabled: "bg-slate-500/15 text-slate-400 border-slate-500/30",
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STYLES[status] || "bg-slate-500/15 text-slate-300 border-slate-500/30";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

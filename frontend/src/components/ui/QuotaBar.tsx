import { formatCompact } from "../../utils/format";

interface QuotaBarProps {
  used: number;
  limit: number | null;
  showLabel?: boolean;
  className?: string;
}

export function QuotaBar({
  used,
  limit,
  showLabel = true,
  className = "",
}: QuotaBarProps) {
  if (!limit || limit <= 0) {
    return (
      <span className={`font-mono text-[12px] text-[var(--text-secondary)] ${className}`}>
        {formatCompact(used)} / ∞
      </span>
    );
  }

  const pct = Math.min(100, Math.round((used / limit) * 100));
  const isCritical = pct >= 85;

  return (
    <div className={`min-w-[120px] space-y-1 ${className}`}>
      {showLabel && (
        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>
            {formatCompact(used)} / {formatCompact(limit)}
          </span>
          <span className={isCritical ? "font-semibold text-[var(--danger)]" : ""}>
            {pct}%
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full border border-[var(--separator)]/70 bg-[var(--card)]"
      >
        <div
          className="h-full rounded-full transition-all motion-reduce:transition-none"
          style={{
            width: `${pct}%`,
            backgroundColor: isCritical ? "var(--danger)" : "var(--quota-fill)",
          }}
        />
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { formatCompact } from "../../utils/format";
import type { ChartBucketPoint, TimeRangeWindow } from "../../utils/timeseries";

interface ActivityChartProps {
  series: ChartBucketPoint[];
  metric: "requests" | "tokens";
  window: TimeRangeWindow;
}

export function ActivityChart({ series, metric, window }: ActivityChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useEffect(() => {
    setActiveIndex(null);
  }, [window, series.length]);

  const stats = useMemo(() => {
    let totalSuccess = 0;
    let totalErrors = 0;
    let totalTokens = 0;
    let peak = 0;

    for (const pt of series) {
      totalSuccess += pt.success;
      totalErrors += pt.errors;
      totalTokens += pt.tokens;
      const val = metric === "requests" ? pt.requests : pt.tokens;
      if (val > peak) peak = val;
    }

    const totalRequests = totalSuccess + totalErrors;
    const successRate =
      totalRequests > 0 ? (totalSuccess / totalRequests) * 100 : 100;

    return {
      totalSuccess,
      totalErrors,
      totalRequests,
      totalTokens,
      peak: Math.max(peak, 1),
      rawPeak: peak,
      successRate,
      successPct: totalRequests > 0 ? (totalSuccess / totalRequests) * 100 : 100,
      errorPct: totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0,
    };
  }, [metric, series]);

  const axisLabels = useMemo(() => {
    if (series.length === 0) return [];
    if (window === "7") {
      return series.map((pt) => pt.label);
    }
    const count = 5;
    const last = series.length - 1;
    const labels: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const idx = Math.round((i * last) / (count - 1));
      labels.push(series[idx].label);
    }
    return labels;
  }, [series, window]);

  const effectiveIndex =
    activeIndex !== null && activeIndex < series.length ? activeIndex : null;
  const hovered = effectiveIndex !== null ? series[effectiveIndex] ?? null : null;
  const unitSuffix = window === "1" ? "/hr" : "/day";
  const rateText =
    stats.successRate % 1 === 0
      ? `${stats.successRate.toFixed(0)}%`
      : `${stats.successRate.toFixed(1)}%`;

  const hoveredRate =
    hovered && hovered.requests > 0
      ? ((hovered.success / hovered.requests) * 100).toFixed(0)
      : null;

  return (
    <div className="space-y-4">
      {/* Summary / Live Hover Readout */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-baseline gap-2.5">
            <span className="text-[28px] leading-[32px] font-semibold tracking-[-0.03em] text-[var(--text)] tabular-nums">
              {hovered
                ? formatCompact(
                    metric === "requests" ? hovered.requests : hovered.tokens
                  )
                : formatCompact(
                    metric === "requests"
                      ? stats.totalRequests
                      : stats.totalTokens
                  )}
            </span>
            <span className="text-[13px] text-[var(--text-secondary)]">
              {hovered
                ? hovered.tooltipLabel
                : metric === "requests"
                  ? "total requests"
                  : "total tokens"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-[var(--text-secondary)] tabular-nums">
            {metric === "requests" ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--chart-1)" }}
                  />
                  <span className="font-medium text-[var(--text)]">
                    {formatCompact(
                      hovered ? hovered.success : stats.totalSuccess
                    )}
                  </span>
                  <span>ok</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--chart-2)" }}
                  />
                  <span className="font-medium text-[var(--text)]">
                    {formatCompact(
                      hovered ? hovered.errors : stats.totalErrors
                    )}
                  </span>
                  <span>err</span>
                </span>
                <span className="text-[var(--text-tertiary)]">
                  {hovered
                    ? hoveredRate !== null
                      ? `${hoveredRate}% success`
                      : "No traffic"
                    : `${rateText} success`}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--chart-1)" }}
                  />
                  <span className="font-medium text-[var(--text)]">
                    {formatCompact(
                      hovered ? hovered.requests : stats.totalRequests
                    )}
                  </span>
                  <span>reqs</span>
                </span>
                <span className="text-[var(--text-tertiary)]">
                  {hovered
                    ? hovered.requests > 0
                      ? `${formatCompact(Math.round(hovered.tokens / hovered.requests))} tok/req`
                      : "No traffic"
                    : stats.totalRequests > 0
                      ? `${formatCompact(Math.round(stats.totalTokens / stats.totalRequests))} avg tok/req`
                      : "0 avg tok/req"}
                </span>
              </>
            )}
          </div>
        </div>

        <span className="text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
          Peak {formatCompact(stats.rawPeak)}
          {unitSuffix}
        </span>
      </div>

      {/* Razor-thin Success / Error Ratio Strip (Requests mode) */}
      {metric === "requests" && stats.totalRequests > 0 && (
        <div
          className="flex h-1 w-full overflow-hidden rounded-full bg-[var(--pill)]"
          aria-hidden="true"
        >
          {stats.successPct > 0 && (
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${stats.successPct}%`,
                backgroundColor: "var(--chart-1)",
              }}
            />
          )}
          {stats.errorPct > 0 && (
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${stats.errorPct}%`,
                backgroundColor: "var(--chart-2)",
              }}
            />
          )}
        </div>
      )}

      {/* Capsule Activity Timeline */}
      <div
        role="group"
        aria-label={
          metric === "requests"
            ? "Request and error activity over time"
            : "Token usage activity over time"
        }
        onMouseLeave={() => setActiveIndex(null)}
        className="pt-2"
      >
        <div
          className={`flex h-40 items-end ${
            window === "7" ? "gap-2.5 sm:gap-4" : "gap-1 sm:gap-1.5"
          }`}
        >
          {series.map((pt, idx) => {
            const total = metric === "requests" ? pt.requests : pt.tokens;
            const totalHeightPct = total > 0 ? Math.max((total / stats.peak) * 100, 5) : 0;
            const isHovered = effectiveIndex === idx;
            const isDimmed = effectiveIndex !== null && !isHovered;

            const successRatio =
              metric === "requests" && total > 0 ? pt.success / total : 1;
            const errorRatio =
              metric === "requests" && total > 0 ? pt.errors / total : 0;

            return (
              <button
                key={pt.bucket}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onBlur={() => setActiveIndex(null)}
                onClick={() =>
                  setActiveIndex((prev) => (prev === idx ? null : idx))
                }
                aria-label={
                  metric === "requests"
                    ? `${pt.tooltipLabel}: ${pt.success} successful, ${pt.errors} errors`
                    : `${pt.tooltipLabel}: ${pt.tokens} tokens`
                }
                className={`group relative flex h-full flex-1 flex-col items-center justify-end rounded-lg px-[1px] transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer ${
                  isDimmed ? "opacity-40" : "opacity-100"
                }`}
              >
                {/* Subtle hover column wash */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 inset-y-0 rounded-lg transition-colors duration-150 ${
                    isHovered ? "bg-[var(--pill)]/60" : "bg-transparent"
                  }`}
                />

                {total === 0 ? (
                  <span
                    aria-hidden="true"
                    className="relative z-10 h-1 w-full max-w-[14px] rounded-full bg-[var(--separator)]/70 transition-colors group-hover:bg-[var(--text-tertiary)]"
                  />
                ) : metric === "requests" ? (
                  <div
                    aria-hidden="true"
                    className="relative z-10 flex w-full max-w-[26px] flex-col justify-end gap-[2px]"
                    style={{ height: `${totalHeightPct}%` }}
                  >
                    {pt.errors > 0 && (
                      <span
                        className="w-full rounded-full transition-all duration-150"
                        style={{
                          height: `${Math.max(errorRatio * 100, 12)}%`,
                          minHeight: "4px",
                          backgroundColor: "var(--chart-2)",
                        }}
                      />
                    )}
                    {pt.success > 0 && (
                      <span
                        className="w-full rounded-full transition-all duration-150"
                        style={{
                          height: `${Math.max(successRatio * 100, 12)}%`,
                          minHeight: "4px",
                          backgroundColor: "var(--chart-1)",
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <span
                    aria-hidden="true"
                    className="relative z-10 w-full max-w-[26px] rounded-full transition-all duration-150"
                    style={{
                      height: `${totalHeightPct}%`,
                      minHeight: "4px",
                      backgroundColor: "var(--chart-1)",
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Minimal Chronological Axis Labels */}
        <div className="mt-3 flex items-center justify-between border-t border-[var(--separator)]/60 pt-2.5 text-[11px] text-[var(--text-tertiary)] tabular-nums">
          {axisLabels.map((lbl, idx) => (
            <span key={`${lbl}-${idx}`} className="truncate">
              {lbl}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

import type { TimeSeriesPoint } from "../api/types";

export type TimeRangeWindow = "1" | "7" | "30";

export interface ChartBucketPoint extends TimeSeriesPoint {
  /** Successful requests in this bucket. */
  success: number;
  /** Short chronological label for X-axis ticks (e.g. "3 AM", "12 AM", "Dec 3"). */
  label: string;
  /** Full chronological label for tooltips (e.g. "Dec 3, 2 AM", "Dec 3, 2026"). */
  tooltipLabel: string;
  /** UTC epoch milliseconds for the start of this bucket. */
  timestampMs: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const hourTickFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  hour12: true,
});

const hourTooltipFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const dayTickFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const dayTooltipFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcHourKey(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(
    d.getUTCDate()
  )} ${pad2(d.getUTCHours())}:00`;
}

function formatUtcDayKey(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(
    d.getUTCDate()
  )}`;
}

/**
 * Builds a complete, chronologically ordered rolling time series for the
 * selected window:
 * - "1":  latest 24 hours in 1-hour intervals (24 buckets)
 * - "7":  latest 7 days in 1-day intervals (7 buckets)
 * - "30": latest 30 days in 1-day intervals (30 buckets)
 *
 * Missing buckets are zero-filled and out-of-range points are excluded.
 */
export function buildRollingTimeSeries(
  points: TimeSeriesPoint[],
  window: TimeRangeWindow,
  now: Date = new Date()
): ChartBucketPoint[] {
  const byBucket = new Map<string, TimeSeriesPoint>();
  for (const pt of points) {
    if (!pt || typeof pt.bucket !== "string") continue;
    byBucket.set(pt.bucket.trim(), pt);
  }

  const result: ChartBucketPoint[] = [];

  if (window === "1") {
    const endHourMs = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      now.getUTCHours(),
      0,
      0,
      0
    );
    for (let offset = 23; offset >= 0; offset -= 1) {
      const ts = endHourMs - offset * HOUR_MS;
      const d = new Date(ts);
      const key = formatUtcHourKey(d);
      const existing = byBucket.get(key);
      const requests = existing?.requests ?? 0;
      const errors = existing?.errors ?? 0;
      result.push({
        bucket: key,
        label: hourTickFormatter.format(d),
        tooltipLabel: hourTooltipFormatter.format(d),
        timestampMs: ts,
        requests,
        errors,
        success: Math.max(0, requests - errors),
        tokens: existing?.tokens ?? 0,
        avg_latency_ms: existing?.avg_latency_ms ?? 0,
      });
    }
    return result;
  }

  const totalDays = window === "7" ? 7 : 30;
  const endDayMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    0,
    0,
    0,
    0
  );

  for (let offset = totalDays - 1; offset >= 0; offset -= 1) {
    const ts = endDayMs - offset * DAY_MS;
    const d = new Date(ts);
    const key = formatUtcDayKey(d);
    const existing = byBucket.get(key);
    const requests = existing?.requests ?? 0;
    const errors = existing?.errors ?? 0;
    result.push({
      bucket: key,
      label: dayTickFormatter.format(d),
      tooltipLabel: dayTooltipFormatter.format(d),
      timestampMs: ts,
      requests,
      errors,
      success: Math.max(0, requests - errors),
      tokens: existing?.tokens ?? 0,
      avg_latency_ms: existing?.avg_latency_ms ?? 0,
    });
  }

  return result;
}

/**
 * Returns the X-axis tick interval so labels stay evenly spaced across
 * 24-hour (every 4h), 7-day (every day), and 30-day (every 5d) views.
 */
export function getXAxisInterval(window: TimeRangeWindow): number {
  if (window === "1") return 3;
  if (window === "7") return 0;
  return 4;
}

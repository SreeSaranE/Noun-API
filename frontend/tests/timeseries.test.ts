import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRollingTimeSeries,
  getXAxisInterval,
} from "../src/utils/timeseries.ts";

test("buildRollingTimeSeries builds 24 chronological hourly buckets with date rollover", () => {
  const now = new Date("2026-12-03T02:45:00Z");
  const series = buildRollingTimeSeries(
    [
      // Out of range (25 hours ago) — must be excluded
      {
        bucket: "2026-12-02 01:00",
        requests: 99,
        errors: 5,
        tokens: 999,
        avg_latency_ms: 100,
      },
      // Start of rolling 24h window
      {
        bucket: "2026-12-02 03:00",
        requests: 12,
        errors: 1,
        tokens: 450,
        avg_latency_ms: 80,
      },
      // Midnight rollover bucket
      {
        bucket: "2026-12-03 00:00",
        requests: 7,
        errors: 0,
        tokens: 210,
        avg_latency_ms: 60,
      },
      // Current hour bucket
      {
        bucket: "2026-12-03 02:00",
        requests: 4,
        errors: 0,
        tokens: 120,
        avg_latency_ms: 50,
      },
    ],
    "1",
    now
  );

  assert.equal(series.length, 24);
  assert.equal(series[0].bucket, "2026-12-02 03:00");
  assert.equal(series[20].bucket, "2026-12-02 23:00");
  assert.equal(series[21].bucket, "2026-12-03 00:00");
  assert.equal(series[23].bucket, "2026-12-03 02:00");

  // Strictly chronological 1-hour spacing
  for (let i = 1; i < series.length; i += 1) {
    assert.equal(series[i].timestampMs - series[i - 1].timestampMs, 3_600_000);
  }

  // Preserved values, success count, and zero-filled gaps
  assert.equal(series[0].requests, 12);
  assert.equal(series[0].success, 11);
  assert.equal(series[0].errors, 1);
  assert.equal(series[1].requests, 0);
  assert.equal(series[1].success, 0);
  assert.equal(series[1].errors, 0);
  assert.equal(series[21].requests, 7);
  assert.equal(series[21].success, 7);
  assert.equal(series[21].errors, 0);
  assert.equal(series[23].requests, 4);
  assert.equal(
    series.some((pt) => pt.bucket === "2026-12-02 01:00"),
    false
  );
});

test("buildRollingTimeSeries builds 7 rolling daily buckets and zero-fills gaps", () => {
  const now = new Date("2026-12-03T18:10:00Z");
  const series = buildRollingTimeSeries(
    [
      // Out of range (8 days ago)
      {
        bucket: "2026-11-26",
        requests: 50,
        errors: 0,
        tokens: 1000,
        avg_latency_ms: 90,
      },
      {
        bucket: "2026-11-27",
        requests: 10,
        errors: 2,
        tokens: 300,
        avg_latency_ms: 70,
      },
      {
        bucket: "2026-12-03",
        requests: 25,
        errors: 1,
        tokens: 800,
        avg_latency_ms: 65,
      },
    ],
    "7",
    now
  );

  assert.equal(series.length, 7);
  assert.deepEqual(
    series.map((p) => p.bucket),
    [
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]
  );
  assert.equal(series[0].label, "Nov 27");
  assert.equal(series[6].label, "Dec 3");
  assert.equal(series[0].requests, 10);
  assert.equal(series[3].requests, 0);
  assert.equal(series[6].requests, 25);
});

test("buildRollingTimeSeries builds 30 rolling daily buckets across month rollover", () => {
  const now = new Date("2026-12-03T09:00:00Z");
  const series = buildRollingTimeSeries([], "30", now);

  assert.equal(series.length, 30);
  assert.equal(series[0].bucket, "2026-11-04");
  assert.equal(series[29].bucket, "2026-12-03");
  for (let i = 1; i < series.length; i += 1) {
    assert.equal(series[i].timestampMs - series[i - 1].timestampMs, 86_400_000);
  }
});

test("getXAxisInterval returns evenly spaced tick intervals", () => {
  assert.equal(getXAxisInterval("1"), 3);
  assert.equal(getXAxisInterval("7"), 0);
  assert.equal(getXAxisInterval("30"), 4);
});

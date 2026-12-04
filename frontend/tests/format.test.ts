import assert from "node:assert/strict";
import test from "node:test";
import {
  formatAdapter,
  formatCompact,
  formatKeyTimestamp,
  formatPayloadForDisplay,
  formatStrategy,
  summarizeAppLimits,
} from "../src/utils/format.ts";

test("formatCompact formats thousands and millions cleanly", () => {
  assert.equal(formatCompact(42), "42");
  assert.equal(formatCompact(1_500), "1.5K");
  assert.equal(formatCompact(2_450_000), "2.5M");
});

test("formatAdapter and formatStrategy map known values and humanize unknowns", () => {
  assert.equal(formatAdapter("gemini"), "Google Gemini");
  assert.equal(formatAdapter("nvidia_nim"), "NVIDIA NIM");
  assert.equal(formatAdapter("custom_adapter"), "custom adapter");

  assert.equal(formatStrategy("round_robin"), "Round Robin");
  assert.equal(formatStrategy("least_recently_used"), "Least Recently Used");
  assert.equal(formatStrategy("lowest_usage"), "Lowest Usage");
  assert.equal(formatStrategy("random"), "Random");
  assert.equal(formatStrategy("priority"), "Priority");
  assert.equal(formatStrategy("weighted_random"), "weighted random");
});

test("formatPayloadForDisplay omits long base64 data URIs", () => {
  const bigBase64 = `data:image/png;base64,${"A".repeat(220)}`;
  const formatted = formatPayloadForDisplay({
    model: "gemini-2.5-flash",
    image: bigBase64,
    short: "data:image/png;base64,abc",
  });
  assert.match(formatted, /\[base64 omitted, 242 chars\]/);
  assert.match(formatted, /"short": "data:image\/png;base64,abc"/);
});

test("summarizeAppLimits joins active limits or returns Unlimited", () => {
  assert.equal(
    summarizeAppLimits({
      rpm_limit: null,
      rpd_limit: null,
      tpd_limit: null,
      max_concurrent: null,
    }),
    "Unlimited"
  );
  assert.equal(
    summarizeAppLimits({
      rpm_limit: 60,
      rpd_limit: 10_000,
      tpd_limit: 1_500_000,
      max_concurrent: 5,
    }),
    "60 RPM · 10.0K RPD · 1.5M TPD · 5 conc"
  );
});

test("formatKeyTimestamp formats local date and time as YYYY-MM-DD HH:mm:ss", () => {
  const sample = new Date(2026, 11, 3, 9, 5, 7);
  assert.equal(formatKeyTimestamp(sample), "2026-12-03 09:05:07");
});

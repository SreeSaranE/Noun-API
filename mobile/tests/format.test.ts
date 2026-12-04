import test from "node:test";
import assert from "node:assert/strict";
import {
  formatAdapter,
  formatCompact,
  formatPayloadForDisplay,
  formatStrategy,
} from "../src/utils/format.ts";

test("formatCompact formats small, K, and M numbers", () => {
  assert.equal(formatCompact(0), "0");
  assert.equal(formatCompact(999), "999");
  assert.equal(formatCompact(1_250), "1.3K");
  assert.equal(formatCompact(1_400_000), "1.4M");
});

test("formatAdapter formats known and fallback adapters", () => {
  assert.equal(formatAdapter("gemini"), "Google Gemini");
  assert.equal(formatAdapter("nvidia_nim"), "NVIDIA NIM");
  assert.equal(formatAdapter("openai_compat"), "openai compat");
});

test("formatStrategy formats known and fallback strategies", () => {
  assert.equal(formatStrategy("round_robin"), "Round Robin");
  assert.equal(formatStrategy("least_recently_used"), "Least Recently Used");
  assert.equal(formatStrategy("lowest_usage"), "Lowest Usage");
  assert.equal(formatStrategy("random"), "Random");
  assert.equal(formatStrategy("priority"), "Priority");
  assert.equal(formatStrategy("custom_mode"), "custom mode");
});

test("formatPayloadForDisplay truncates long base64 data URIs while preserving normal fields", () => {
  const bigBase64 = `data:image/png;base64,${"A".repeat(250)}`;
  const output = formatPayloadForDisplay({
    model: "gemini-2.5-flash",
    image: bigBase64,
    short: "data:text/plain;base64,SGVsbG8=",
  });
  assert.ok(output.includes('"model": "gemini-2.5-flash"'));
  assert.ok(output.includes("[base64 omitted, 272 chars]"));
  assert.ok(output.includes("data:text/plain;base64,SGVsbG8="));
  assert.ok(!output.includes("A".repeat(200)));
});

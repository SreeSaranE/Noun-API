import test from "node:test";
import assert from "node:assert/strict";
import {
  getErrorMessage,
  isLocalDevHostname,
  parseOptionalPositiveInt,
  parsePositiveInt,
  shouldAttachAuthToken,
  validateServerUrl,
} from "../src/utils/validation.ts";

test("parseOptionalPositiveInt returns null for empty or whitespace", () => {
  assert.deepEqual(parseOptionalPositiveInt("", "RPM Limit"), { value: null });
  assert.deepEqual(parseOptionalPositiveInt("   ", "RPM Limit"), { value: null });
});

test("parseOptionalPositiveInt parses valid positive integers", () => {
  assert.deepEqual(parseOptionalPositiveInt("60", "RPM Limit"), { value: 60 });
  assert.deepEqual(parseOptionalPositiveInt(" 1000 ", "TPD Limit"), { value: 1000 });
});

test("parseOptionalPositiveInt rejects zero, negative, decimal, and NaN strings", () => {
  for (const bad of ["0", "-10", "1.5", "1.5.2", "abc", "12px"]) {
    const res = parseOptionalPositiveInt(bad, "RPM Limit");
    assert.equal(res.value, null);
    assert.ok(res.error, `expected error for "${bad}"`);
  }
});

test("parsePositiveInt uses default when empty and validates non-empty", () => {
  assert.deepEqual(parsePositiveInt("", "Priority", 100), { value: 100 });
  assert.deepEqual(parsePositiveInt("25", "Priority", 100), { value: 25 });
  const bad = parsePositiveInt("-1", "Priority", 100);
  assert.ok(bad.error);
});

test("isLocalDevHostname identifies loopback and RFC1918 hosts", () => {
  assert.equal(isLocalDevHostname("localhost"), true);
  assert.equal(isLocalDevHostname("127.0.0.1"), true);
  assert.equal(isLocalDevHostname("10.0.2.2"), true);
  assert.equal(isLocalDevHostname("192.168.1.42"), true);
  assert.equal(isLocalDevHostname("172.16.0.5"), true);
  assert.equal(isLocalDevHostname("devbox.local"), true);
  assert.equal(isLocalDevHostname("172.32.0.1"), false);
  assert.equal(isLocalDevHostname("api.example.com"), false);
});

test("validateServerUrl requires https for remote hosts and allows http for local dev", () => {
  assert.deepEqual(
    validateServerUrl("https://api-manager-backend-y7n5.onrender.com/"),
    { url: "https://api-manager-backend-y7n5.onrender.com" }
  );
  assert.deepEqual(
    validateServerUrl("http://localhost:8000/"),
    { url: "http://localhost:8000" }
  );
  assert.deepEqual(
    validateServerUrl("http://192.168.1.10:8000"),
    { url: "http://192.168.1.10:8000" }
  );

  const remoteHttp = validateServerUrl("http://evil.example.com");
  assert.equal(remoteHttp.url, null);
  assert.ok(remoteHttp.error?.includes("https://"));

  const ftp = validateServerUrl("ftp://example.com");
  assert.equal(ftp.url, null);
  assert.ok(ftp.error);
});

test("getErrorMessage extracts Error message or falls back", () => {
  assert.equal(getErrorMessage(new Error("Boom"), "Fallback"), "Boom");
  assert.equal(getErrorMessage("Custom", "Fallback"), "Custom");
  assert.equal(getErrorMessage({}, "Fallback"), "Fallback");
});

test("shouldAttachAuthToken blocks token on auth=false or cross-origin override URLs", () => {
  const stored = "https://api-manager-backend-y7n5.onrender.com";
  assert.equal(shouldAttachAuthToken(true, stored), true);
  assert.equal(shouldAttachAuthToken(true, stored, `${stored}/`), true);
  assert.equal(shouldAttachAuthToken(false, stored), false);
  assert.equal(shouldAttachAuthToken(false, stored, stored), false);
  assert.equal(shouldAttachAuthToken(true, stored, "https://attacker.example.com"), false);
  assert.equal(shouldAttachAuthToken(true, stored, "http://api-manager-backend-y7n5.onrender.com"), false);
});

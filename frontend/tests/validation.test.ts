import assert from "node:assert/strict";
import test from "node:test";
import {
  getErrorMessage,
  isLocalDevHostname,
  parseOptionalPositiveInt,
  parsePositiveInt,
  shouldAttachAuthToken,
  validateServerUrl,
} from "../src/utils/validation.ts";

test("parseOptionalPositiveInt handles empty, valid, and invalid inputs", () => {
  assert.deepEqual(parseOptionalPositiveInt("", "RPM"), { value: null });
  assert.deepEqual(parseOptionalPositiveInt("   ", "RPM"), { value: null });
  assert.deepEqual(parseOptionalPositiveInt("60", "RPM"), { value: 60 });
  assert.match(parseOptionalPositiveInt("0", "RPM").error ?? "", /greater than 0/);
  assert.match(parseOptionalPositiveInt("-5", "RPM").error ?? "", /positive whole number/);
  assert.match(parseOptionalPositiveInt("12.5", "RPM").error ?? "", /positive whole number/);
  assert.match(parseOptionalPositiveInt("12abc", "RPM").error ?? "", /positive whole number/);
});

test("parsePositiveInt supports defaults and rejects invalid input", () => {
  assert.deepEqual(parsePositiveInt("", "Priority", 100), { value: 100 });
  assert.match(parsePositiveInt("", "Priority").error ?? "", /required/);
  assert.deepEqual(parsePositiveInt("25", "Priority", 100), { value: 25 });
  assert.match(parsePositiveInt("0", "Priority", 100).error ?? "", /greater than 0/);
});

test("isLocalDevHostname detects localhost and RFC1918 private LAN hosts", () => {
  assert.equal(isLocalDevHostname("localhost"), true);
  assert.equal(isLocalDevHostname("127.0.0.1"), true);
  assert.equal(isLocalDevHostname("[::1]"), true);
  assert.equal(isLocalDevHostname("192.168.1.42"), true);
  assert.equal(isLocalDevHostname("10.0.0.5"), true);
  assert.equal(isLocalDevHostname("172.16.0.1"), true);
  assert.equal(isLocalDevHostname("172.32.0.1"), false);
  assert.equal(isLocalDevHostname("api-manager-backend-y7n5.onrender.com"), false);
});

test("validateServerUrl enforces https for remote hosts and allows http for local dev", () => {
  assert.deepEqual(
    validateServerUrl("https://api-manager-backend-y7n5.onrender.com/"),
    { url: "https://api-manager-backend-y7n5.onrender.com" }
  );
  assert.deepEqual(validateServerUrl("http://localhost:8000/"), {
    url: "http://localhost:8000",
  });
  assert.deepEqual(validateServerUrl("http://192.168.1.10:8000"), {
    url: "http://192.168.1.10:8000",
  });
  assert.match(
    validateServerUrl("http://example.com").error ?? "",
    /Remote servers must use https:\/\//
  );
  assert.match(
    validateServerUrl("https://user:pass@example.com").error ?? "",
    /credentials/
  );
  assert.match(
    validateServerUrl("https://example.com?foo=bar").error ?? "",
    /query parameters/
  );
  assert.match(
    validateServerUrl("https://example.com#section").error ?? "",
    /fragments/
  );
  assert.match(validateServerUrl("ftp://example.com").error ?? "", /https:\/\//);
  assert.match(validateServerUrl("not a url").error ?? "", /valid/);
});

test("shouldAttachAuthToken scopes bearer tokens by auth flag and origin", () => {
  const stored = "https://api-manager-backend-y7n5.onrender.com";
  assert.equal(shouldAttachAuthToken(true, stored), true);
  assert.equal(shouldAttachAuthToken(false, stored), false);
  assert.equal(
    shouldAttachAuthToken(true, stored, "https://api-manager-backend-y7n5.onrender.com"),
    true
  );
  assert.equal(
    shouldAttachAuthToken(true, stored, "https://evil.example.com"),
    false
  );
});

test("getErrorMessage safely extracts messages from unknown errors", () => {
  assert.equal(getErrorMessage(new Error("boom"), "fallback"), "boom");
  assert.equal(getErrorMessage("raw message", "fallback"), "raw message");
  assert.equal(getErrorMessage({ nope: true }, "fallback"), "fallback");
});

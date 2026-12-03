import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  apiRequest,
  getStoredToken,
  onUnauthorized,
  setBackendUrl,
  setStoredToken,
} from "../src/api/client.ts";

function installMemoryStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

test("setBackendUrl rejects remote http:// URLs and allows localhost", () => {
  installMemoryStorage();
  assert.throws(() => setBackendUrl("http://remote.example.com"), /https:\/\//);
  setBackendUrl("http://localhost:8000/");
  setBackendUrl("https://api-manager-backend-y7n5.onrender.com/");
});

test("apiRequest omits Authorization when auth is false and does not evict token on unauthenticated 401", async () => {
  installMemoryStorage();
  setBackendUrl("https://api-manager-backend-y7n5.onrender.com");
  setStoredToken("secret-jwt");

  let unauthorizedFired = false;
  const unsub = onUnauthorized(() => {
    unauthorizedFired = true;
  });

  const seenHeaders: Headers[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seenHeaders.push(new Headers(init?.headers));
    return new Response(JSON.stringify({ detail: "Invalid credentials" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        apiRequest("/api/admin/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: "a@b.com", password: "wrong" }),
          auth: false,
        }),
      (err: unknown) => err instanceof ApiError && err.status === 401
    );
    assert.equal(seenHeaders[0].has("Authorization"), false);
    assert.equal(unauthorizedFired, false);
    assert.equal(getStoredToken(), "secret-jwt");
  } finally {
    globalThis.fetch = origFetch;
    unsub();
  }
});

test("apiRequest sends Authorization on authenticated requests and evicts token on 401", async () => {
  installMemoryStorage();
  setBackendUrl("https://api-manager-backend-y7n5.onrender.com");
  setStoredToken("expired-jwt");

  let unauthorizedFired = false;
  const unsub = onUnauthorized(() => {
    unauthorizedFired = true;
  });

  const seenHeaders: Headers[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seenHeaders.push(new Headers(init?.headers));
    return new Response(JSON.stringify({ detail: "Token expired" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => apiRequest("/api/admin/providers"),
      (err: unknown) => err instanceof ApiError && err.status === 401
    );
    assert.equal(seenHeaders[0].get("Authorization"), "Bearer expired-jwt");
    assert.equal(unauthorizedFired, true);
    assert.equal(getStoredToken(), null);
  } finally {
    globalThis.fetch = origFetch;
    unsub();
  }
});

test("apiRequest marks externally aborted requests with isAborted=true", async () => {
  installMemoryStorage();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => apiRequest("/api/admin/logs", { signal: controller.signal }),
    (err: unknown) =>
      err instanceof ApiError && err.isAborted === true && err.isNetworkError === true
  );
});

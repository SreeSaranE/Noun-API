import assert from "node:assert/strict";
import test from "node:test";
import {
  cachedApiRequest,
  clearApiCache,
  invalidateApiCache,
} from "../src/api/cache.ts";

test("cachedApiRequest caches GET results, deduplicates in-flight calls, and respects invalidation", async () => {
  clearApiCache();
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const current = calls;
    await new Promise<void>((resolve, reject) => {
      if (init?.signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const timer = setTimeout(resolve, 10);
      init?.signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true }
      );
    });
    return new Response(JSON.stringify({ count: current }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    // Concurrent calls share a single in-flight request
    const [a, b] = await Promise.all([
      cachedApiRequest<{ count: number }>("/api/admin/providers"),
      cachedApiRequest<{ count: number }>("/api/admin/providers"),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.count, 1);
    assert.equal(b.count, 1);

    // Subsequent call within TTL hits cache
    const c = await cachedApiRequest<{ count: number }>("/api/admin/providers");
    assert.equal(calls, 1);
    assert.equal(c.count, 1);

    // Prefix invalidation clears cached entry
    invalidateApiCache("/api/admin/providers");
    const d = await cachedApiRequest<{ count: number }>("/api/admin/providers");
    assert.equal(calls, 2);
    assert.equal(d.count, 2);

    // force=true bypasses cache
    const e = await cachedApiRequest<{ count: number }>("/api/admin/providers", {
      force: true,
    });
    assert.equal(calls, 3);
    assert.equal(e.count, 3);

    // Aborted caller signal must not poison a subsequent caller (React StrictMode)
    invalidateApiCache("/api/admin/analytics/usage");
    const c1 = new AbortController();
    const p1 = cachedApiRequest<{ count: number }>("/api/admin/analytics/usage", {
      requestOptions: { signal: c1.signal },
    });
    c1.abort();
    const p2 = cachedApiRequest<{ count: number }>("/api/admin/analytics/usage");
    await assert.rejects(() => p1);
    const res2 = await p2;
    assert.equal(typeof res2.count, "number");
  } finally {
    clearApiCache();
    globalThis.fetch = origFetch;
  }
});

test("invalidateApiCache prevents stale in-flight GET from repopulating cache", async () => {
  clearApiCache();
  let calls = 0;
  let resolveFirst!: () => void;
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    calls += 1;
    const current = calls;
    if (current === 1) {
      await new Promise<void>((r) => {
        resolveFirst = r;
      });
    }
    return new Response(JSON.stringify({ version: current }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const firstPromise = cachedApiRequest<{ version: number }>("/api/admin/models");
    // Invalidate while first GET is still in flight
    invalidateApiCache("/api/admin/models");
    // Complete the stale in-flight request
    resolveFirst();
    const first = await firstPromise;
    assert.equal(first.version, 1);

    // Next read MUST NOT receive stale cached version 1; it must refetch version 2
    const second = await cachedApiRequest<{ version: number }>("/api/admin/models");
    assert.equal(calls, 2);
    assert.equal(second.version, 2);
  } finally {
    clearApiCache();
    globalThis.fetch = origFetch;
  }
});

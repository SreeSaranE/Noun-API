import {
  apiRequest,
  type ApiRequestOptions,
  getBackendUrl,
  onBackendUrlChange,
  onUnauthorized,
} from "./client.ts";

interface CacheEntry<T> {
  path: string;
  data: T;
  expiresAt: number;
}

interface InflightEntry {
  path: string;
  promise: Promise<unknown>;
}

interface RequestTracker {
  path: string;
  invalidated: boolean;
}

const DEFAULT_TTL_MS = 15_000;
const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, InflightEntry>();
const activeTrackers = new Set<RequestTracker>();

function buildCacheKey(path: string, baseUrl?: string): string {
  const effectiveBase = (baseUrl ?? getBackendUrl()).trim().replace(/\/+$/, "");
  return `${effectiveBase}::${path}`;
}

onUnauthorized(() => {
  clearApiCache();
});

onBackendUrlChange(() => {
  clearApiCache();
});

export function clearApiCache(): void {
  cache.clear();
  inflight.clear();
  for (const tracker of activeTrackers) {
    tracker.invalidated = true;
  }
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    clearApiCache();
    return;
  }
  for (const [key, entry] of cache.entries()) {
    if (entry.path.startsWith(prefix)) {
      cache.delete(key);
    }
  }
  for (const [key, entry] of inflight.entries()) {
    if (entry.path.startsWith(prefix)) {
      inflight.delete(key);
    }
  }
  for (const tracker of activeTrackers) {
    if (tracker.path.startsWith(prefix)) {
      tracker.invalidated = true;
    }
  }
}

export function getCachedData<T>(path: string, baseUrl?: string): T | null {
  const cacheKey = buildCacheKey(path, baseUrl);
  const entry = cache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(cacheKey);
    return null;
  }
  return entry.data as T;
}

export async function cachedApiRequest<T>(
  path: string,
  options: { ttlMs?: number; force?: boolean; requestOptions?: ApiRequestOptions } = {}
): Promise<T> {
  const { ttlMs = DEFAULT_TTL_MS, force = false, requestOptions } = options;
  const hasCallerSignal = Boolean(requestOptions?.signal);
  const cacheKey = buildCacheKey(path, requestOptions?.baseUrl);

  if (!force) {
    const hit = getCachedData<T>(path, requestOptions?.baseUrl);
    if (hit !== null) return hit;

    if (!hasCallerSignal) {
      const pending = inflight.get(cacheKey);
      if (pending) return pending.promise as Promise<T>;
    }
  }

  const tracker: RequestTracker = { path, invalidated: false };
  activeTrackers.add(tracker);

  const req = apiRequest<T>(path, requestOptions)
    .then((data) => {
      if (!tracker.invalidated) {
        cache.set(cacheKey, { path, data, expiresAt: Date.now() + ttlMs });
      }
      return data;
    })
    .finally(() => {
      activeTrackers.delete(tracker);
      if (!hasCallerSignal && inflight.get(cacheKey)?.promise === req) {
        inflight.delete(cacheKey);
      }
    });

  if (!hasCallerSignal) {
    inflight.set(cacheKey, { path, promise: req });
  }
  return req;
}

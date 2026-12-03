import {
  apiRequest,
  type ApiRequestOptions,
  onUnauthorized,
} from "./client.ts";

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 15_000;
const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

onUnauthorized(() => {
  clearApiCache();
});

export function clearApiCache(): void {
  cache.clear();
  inflight.clear();
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}

export function getCachedData<T>(path: string): T | null {
  const entry = cache.get(path);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(path);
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

  if (!force) {
    const hit = getCachedData<T>(path);
    if (hit !== null) return hit;

    if (!hasCallerSignal) {
      const pending = inflight.get(path);
      if (pending) return pending as Promise<T>;
    }
  }

  const req = apiRequest<T>(path, requestOptions)
    .then((data) => {
      cache.set(path, { data, expiresAt: Date.now() + ttlMs });
      return data;
    })
    .finally(() => {
      if (!hasCallerSignal && inflight.get(path) === req) {
        inflight.delete(path);
      }
    });

  if (!hasCallerSignal) {
    inflight.set(path, req);
  }
  return req;
}

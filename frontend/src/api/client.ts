import { shouldAttachAuthToken, validateServerUrl } from "../utils/validation.ts";

const envApiUrl = (
  import.meta as ImportMeta & { env?: Record<string, string | undefined> }
).env?.VITE_API_BASE_URL;

export const DEFAULT_BACKEND_URL =
  envApiUrl?.trim().replace(/\/+$/, "") ||
  "https://api-manager-backend-y7n5.onrender.com";

const BACKEND_URL_STORAGE_KEY = "noun_api_backend_url";
const TOKEN_STORAGE_KEY = "api_manager_admin_token";
const USER_STORAGE_KEY = "api_manager_admin_user";
const DEFAULT_TIMEOUT_MS = 15_000;

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

type BackendUrlListener = (url: string) => void;
const backendUrlListeners = new Set<BackendUrlListener>();

export function onBackendUrlChange(listener: BackendUrlListener): () => void {
  backendUrlListeners.add(listener);
  return () => {
    backendUrlListeners.delete(listener);
  };
}

function notifyBackendUrlChange(url: string): void {
  for (const listener of backendUrlListeners) {
    try {
      listener(url);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors so session cleanup always completes.
    }
  }
  if (typeof window !== "undefined" && typeof Event !== "undefined") {
    window.dispatchEvent(new Event("auth:unauthorized"));
  }
}

function getLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function getSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

export function getBackendUrl(): string {
  const stored = getLocalStorage()?.getItem(BACKEND_URL_STORAGE_KEY)?.trim();
  if (!stored) return DEFAULT_BACKEND_URL;
  const validated = validateServerUrl(stored);
  return validated.url ?? DEFAULT_BACKEND_URL;
}

export function setBackendUrl(url: string | null): void {
  const storage = getLocalStorage();
  const trimmed = url?.trim() || "";
  if (!trimmed) {
    storage?.removeItem(BACKEND_URL_STORAGE_KEY);
    notifyBackendUrlChange(DEFAULT_BACKEND_URL);
    return;
  }
  const validated = validateServerUrl(trimmed);
  if (!validated.url) {
    throw new Error(validated.error || "Invalid server URL.");
  }
  storage?.setItem(BACKEND_URL_STORAGE_KEY, validated.url);
  notifyBackendUrlChange(validated.url);
}

export async function checkBackendAvailable(
  url?: string,
  timeoutMs = 8_000
): Promise<boolean> {
  const raw = (url ?? getBackendUrl()).trim();
  const validated = validateServerUrl(raw);
  if (!validated.url) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${validated.url}/api/admin/auth/status`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function getStoredToken(): string | null {
  return getLocalStorage()?.getItem(TOKEN_STORAGE_KEY) ?? null;
}

export function setStoredToken(token: string | null): void {
  getSessionStorage()?.removeItem(TOKEN_STORAGE_KEY);
  const storage = getLocalStorage();
  if (!storage) return;
  if (token) {
    storage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    storage.removeItem(TOKEN_STORAGE_KEY);
    storage.removeItem(USER_STORAGE_KEY);
  }
}

export function getStoredUser<T>(): T | null {
  try {
    const raw = getLocalStorage()?.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setStoredUser<T>(user: T | null): void {
  const storage = getLocalStorage();
  if (!storage) return;
  if (user) {
    storage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    storage.removeItem(USER_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  isAborted: boolean;

  constructor(
    status: number,
    message: string,
    isNetworkError = false,
    isAborted = false
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.isAborted = isAborted;
  }
}

export interface ApiRequestOptions extends RequestInit {
  auth?: boolean;
  timeoutMs?: number;
  baseUrl?: string;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    auth = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    baseUrl: overrideBaseUrl,
    signal: externalSignal,
    ...fetchOptions
  } = options;

  const storedBaseUrl = getBackendUrl();
  let targetBaseUrl = storedBaseUrl;
  if (overrideBaseUrl) {
    const validated = validateServerUrl(overrideBaseUrl);
    if (!validated.url) {
      throw new ApiError(0, validated.error || "Invalid server URL.", true, false);
    }
    targetBaseUrl = validated.url;
  }

  const token = getStoredToken();
  const headers = new Headers(fetchOptions.headers || {});
  if (!headers.has("Content-Type") && fetchOptions.body) {
    headers.set("Content-Type", "application/json");
  }

  const canAttachAuth = shouldAttachAuthToken(auth, storedBaseUrl, overrideBaseUrl);
  const sentAuth = Boolean(canAttachAuth && token);
  if (sentAuth && token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ApiError(0, "Request cancelled", true, true);
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${targetBaseUrl}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (externallyAborted) {
      throw new ApiError(0, "Request cancelled", true, true);
    }
    if (timedOut) {
      throw new ApiError(
        0,
        "Request timed out. Check server connection.",
        true,
        false
      );
    }
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "Request cancelled"
        : "Cannot reach server. Check your network or server URL.";
    throw new ApiError(0, message, true, err instanceof Error && err.name === "AbortError");
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401 && sentAuth) {
      setStoredToken(null);
      notifyUnauthorized();
    }
    const detail = extractErrorDetail(data) || `Request failed (${res.status})`;
    throw new ApiError(res.status, detail);
  }

  return data as T;
}

function extractErrorDetail(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const nested = (detail as { error?: { message?: unknown } }).error?.message;
    if (typeof nested === "string" && nested.trim()) {
      return nested;
    }
  }
  if (Array.isArray(detail)) {
    const parts = detail
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const e = entry as { loc?: unknown[]; msg?: unknown };
        const field =
          Array.isArray(e.loc) && e.loc.length > 0
            ? String(e.loc[e.loc.length - 1])
            : "field";
        return typeof e.msg === "string" ? `${field}: ${e.msg}` : null;
      })
      .filter((p): p is string => Boolean(p));
    if (parts.length > 0) return parts.join("; ");
  }
  return null;
}

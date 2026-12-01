export const DEFAULT_BACKEND_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ||
  "https://api-manager-backend-z4lt.onrender.com";

const BACKEND_URL_STORAGE_KEY = "noun_api_backend_url";
const TOKEN_STORAGE_KEY = "api_manager_admin_token";
const USER_STORAGE_KEY = "api_manager_admin_user";

export function getBackendUrl(): string {
  return localStorage.getItem(BACKEND_URL_STORAGE_KEY)?.replace(/\/$/, "") || DEFAULT_BACKEND_URL;
}

export let API_BASE_URL = getBackendUrl();

export function setBackendUrl(url: string | null): void {
  const cleaned = url?.trim().replace(/\/$/, "") || "";
  if (cleaned) {
    localStorage.setItem(BACKEND_URL_STORAGE_KEY, cleaned);
  } else {
    localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
  }
  API_BASE_URL = getBackendUrl();
}

export async function checkBackendAvailable(url?: string, timeoutMs = 8000): Promise<boolean> {
  const target = (url ?? getBackendUrl()).trim().replace(/\/$/, "");
  if (!target) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${target}/api/admin/auth/status`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  }
}

export function getStoredUser<T>(): T | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setStoredUser<T>(user: T | null): void {
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${getBackendUrl()}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401) {
      setStoredToken(null);
      window.dispatchEvent(new Event("auth:unauthorized"));
    }
    const detail =
      data?.detail?.error?.message ||
      (typeof data?.detail === "string" ? data.detail : null) ||
      (Array.isArray(data?.detail)
        ? data.detail
            .map((e: any) => `${e.loc?.slice(-1)[0] || "field"}: ${e.msg}`)
            .join("; ")
        : null) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, detail);
  }

  return data as T;
}

import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const TOKEN_KEY = "noun_api_admin_token";
const USER_KEY = "noun_api_admin_user";
const SERVER_URL_KEY = "noun_api_server_url";
export const DEFAULT_API_URL =
  (process.env.EXPO_PUBLIC_API_URL || "https://api-manager-backend-z4lt.onrender.com").replace(
    /\/+$/,
    ""
  );

let memoryBaseUrl: string | null = null;
let memoryToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

function notifyUnauthorized(): void {
  unauthorizedListeners.forEach((fn) => fn());
}

async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function setSecureItem(key: string, value: string | null): Promise<void> {
  if (Platform.OS === "web") {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // ignore storage errors on web
    }
    return;
  }
  if (value === null) {
    await SecureStore.deleteItemAsync(key);
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

export async function getStoredToken(): Promise<string | null> {
  if (memoryToken !== null) return memoryToken;
  memoryToken = await getSecureItem(TOKEN_KEY);
  return memoryToken;
}

export async function setStoredToken(token: string | null): Promise<void> {
  memoryToken = token;
  await setSecureItem(TOKEN_KEY, token);
  if (token === null) {
    await setSecureItem(USER_KEY, null);
  }
}

export async function getStoredUser<T>(): Promise<T | null> {
  try {
    const raw = await getSecureItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setStoredUser<T>(user: T | null): Promise<void> {
  await setSecureItem(USER_KEY, user ? JSON.stringify(user) : null);
}

export async function checkServerAvailable(url?: string, timeoutMs = 8000): Promise<boolean> {
  const target = (url || (await getStoredServerUrl())).trim().replace(/\/+$/, "");
  if (!/^https?:\/\/.+/i.test(target)) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${target}/api/admin/auth/status`, {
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

export async function getStoredServerUrl(): Promise<string> {
  if (memoryBaseUrl !== null) return memoryBaseUrl;
  const saved = await getSecureItem(SERVER_URL_KEY);
  const resolved = (saved || DEFAULT_API_URL).replace(/\/+$/, "");
  memoryBaseUrl = resolved;
  return resolved;
}

export async function setStoredServerUrl(url: string): Promise<string> {
  const normalized = url.trim().replace(/\/+$/, "");
  memoryBaseUrl = normalized;
  await setSecureItem(SERVER_URL_KEY, normalized);
  return normalized;
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  constructor(status: number, message: string, isNetworkError = false) {
    super(message);
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  overrideBaseUrl?: string
): Promise<T> {
  const baseUrl = (overrideBaseUrl || (await getStoredServerUrl())).replace(/\/+$/, "");
  const token = await getStoredToken();

  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } catch (err: any) {
    const msg =
      err?.name === "AbortError"
        ? "Request timed out. Check server connection."
        : "Cannot reach server. Check your network or server URL.";
    throw new ApiError(0, msg, true);
  } finally {
    clearTimeout(timer);
  }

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
      await setStoredToken(null);
      notifyUnauthorized();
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

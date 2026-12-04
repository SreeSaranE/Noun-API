import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { shouldAttachAuthToken, validateServerUrl } from "../utils/validation";

const TOKEN_KEY = "noun_api_admin_token";
const USER_KEY = "noun_api_admin_user";
const SERVER_URL_KEY = "noun_api_server_url";
export const DEFAULT_API_URL =
  (process.env.EXPO_PUBLIC_API_URL || "https://api-manager-backend-y7n5.onrender.com").replace(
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
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    await SecureStore.deleteItemAsync(key).catch(() => {});
    return null;
  }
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
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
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
  const raw = (url || (await getStoredServerUrl())).trim().replace(/\/+$/, "");
  const validated = validateServerUrl(raw);
  if (!validated.url) return false;
  const target = validated.url;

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
  const saved = (await getSecureItem(SERVER_URL_KEY))?.trim();
  const validated = saved ? validateServerUrl(saved) : null;
  const resolved = validated?.url ?? DEFAULT_API_URL;
  memoryBaseUrl = resolved;
  return resolved;
}

export async function setStoredServerUrl(url: string): Promise<string> {
  const validated = validateServerUrl(url);
  if (!validated.url) {
    throw new Error(validated.error || "Invalid server URL.");
  }
  memoryBaseUrl = validated.url;
  await setSecureItem(SERVER_URL_KEY, validated.url);
  return validated.url;
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  isAborted: boolean;
  constructor(status: number, message: string, isNetworkError = false, isAborted = false) {
    super(message);
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.isAborted = isAborted;
  }
}

export interface ApiRequestOptions extends RequestInit {
  auth?: boolean;
  timeoutMs?: number;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  overrideBaseUrl?: string
): Promise<T> {
  const { auth = true, timeoutMs = 15000, signal: externalSignal, ...fetchOptions } = options;
  const storedBaseUrl = await getStoredServerUrl();
  const rawBaseUrl = (overrideBaseUrl || storedBaseUrl).replace(/\/+$/, "");
  const validated = validateServerUrl(rawBaseUrl);
  if (!validated.url) {
    throw new ApiError(0, validated.error || "Invalid server URL.");
  }
  const baseUrl = validated.url;
  const canAttachAuth = shouldAttachAuthToken(auth, storedBaseUrl, overrideBaseUrl);
  const token = canAttachAuth ? await getStoredToken() : null;

  const headers = new Headers(fetchOptions.headers || {});
  if (!headers.has("Content-Type") && fetchOptions.body) {
    headers.set("Content-Type", "application/json");
  }
  const sentAuth = Boolean(token);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (externalSignal?.aborted && !timedOut) {
      throw new ApiError(0, "Request cancelled", true, true);
    }
    const isAbort = err instanceof Error && err.name === "AbortError";
    const msg = isAbort
      ? "Request timed out. Check server connection."
      : "Cannot reach server. Check your network or server URL.";
    throw new ApiError(0, msg, true);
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
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401 && sentAuth) {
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

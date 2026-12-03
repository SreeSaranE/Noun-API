const POSITIVE_INT_RE = /^\d+$/;

export function parseOptionalPositiveInt(
  raw: string,
  fieldName: string
): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  if (!POSITIVE_INT_RE.test(trimmed)) {
    return { value: null, error: `${fieldName} must be a positive whole number` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { value: null, error: `${fieldName} must be greater than 0` };
  }
  return { value: parsed };
}

export function parsePositiveInt(
  raw: string,
  fieldName: string,
  defaultValue?: number
): { value: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    if (defaultValue !== undefined) return { value: defaultValue };
    return { value: 0, error: `${fieldName} is required` };
  }
  if (!POSITIVE_INT_RE.test(trimmed)) {
    return { value: 0, error: `${fieldName} must be a positive whole number` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return { value: 0, error: `${fieldName} must be greater than 0` };
  }
  return { value: parsed };
}

export function isLocalDevHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "10.0.2.2" ||
    host.endsWith(".local")
  ) {
    return true;
  }
  // RFC1918 private LAN ranges for local dev servers
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const m172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function validateServerUrl(raw: string): { url: string | null; error?: string } {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { url: null, error: "Enter a Server URL." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, error: "Enter a valid https:// Server URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { url: null, error: "Server URL must start with https://." };
  }
  if (parsed.username || parsed.password) {
    return { url: null, error: "Server URL must not contain embedded credentials." };
  }
  if (parsed.search || parsed.hash) {
    return { url: null, error: "Server URL must not contain query parameters or fragments." };
  }
  if (parsed.protocol === "http:" && !isLocalDevHostname(parsed.hostname)) {
    return {
      url: null,
      error: "Remote servers must use https:// (http:// is allowed only for local/LAN hosts).",
    };
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return { url: `${parsed.origin}${normalizedPath}` };
}

export function getUrlOrigin(url: string): string {
  try {
    return new URL(url).origin.toLowerCase();
  } catch {
    return url.trim().replace(/\/+$/, "").toLowerCase();
  }
}

export function shouldAttachAuthToken(
  auth: boolean,
  storedBaseUrl: string,
  overrideBaseUrl?: string
): boolean {
  if (!auth) return false;
  if (!overrideBaseUrl) return true;
  return getUrlOrigin(overrideBaseUrl) === getUrlOrigin(storedBaseUrl);
}

export function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  return fallback;
}

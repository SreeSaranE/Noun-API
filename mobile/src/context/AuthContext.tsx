import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  apiRequest,
  getStoredServerUrl,
  getStoredToken,
  getStoredUser,
  onUnauthorized,
  setStoredServerUrl,
  setStoredToken,
  setStoredUser,
} from "../api/client";
import { clearApiCache } from "../api/cache";
import { AdminUser } from "../api/types";

interface AuthContextValue {
  user: AdminUser | null;
  serverUrl: string;
  setupRequired: boolean;
  loading: boolean;
  checkServer: (url: string) => Promise<boolean>;
  login: (url: string, email: string, password: string) => Promise<void>;
  setup: (url: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [serverUrl, setServerUrl] = useState("");
  const [setupRequired, setSetupRequired] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    return onUnauthorized(() => {
      setStoredUser(null).catch(() => undefined);
      setUser(null);
    });
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const url = await getStoredServerUrl();
        setServerUrl(url);
        const [token, cachedUser] = await Promise.all([
          getStoredToken(),
          getStoredUser<AdminUser>(),
        ]);
        if (token && cachedUser) {
          setUser(cachedUser);
          setLoading(false);
        }

        const status = await apiRequest<{ setup_required: boolean }>(
          "/api/admin/auth/status",
          { auth: false },
          url
        );
        setSetupRequired(status.setup_required);
        if (status.setup_required) {
          await setStoredToken(null);
          setUser(null);
        } else if (token) {
          const me = await apiRequest<AdminUser>("/api/admin/auth/me", {}, url);
          await setStoredUser(me);
          setUser(me);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await setStoredToken(null);
          setUser(null);
        }
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  const checkServer = useCallback(async (url: string): Promise<boolean> => {
    const clean = await setStoredServerUrl(url);
    setServerUrl(clean);
    const status = await apiRequest<{ setup_required: boolean }>(
      "/api/admin/auth/status",
      { auth: false },
      clean
    );
    setSetupRequired(status.setup_required);
    return status.setup_required;
  }, []);

  const login = useCallback(async (url: string, email: string, password: string) => {
    const clean = await setStoredServerUrl(url);
    setServerUrl(clean);
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/login",
      { method: "POST", auth: false, body: JSON.stringify({ email, password }) },
      clean
    );
    await setStoredToken(res.access_token);
    await setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
  }, []);

  const setup = useCallback(async (url: string, email: string, password: string) => {
    const clean = await setStoredServerUrl(url);
    setServerUrl(clean);
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/setup",
      { method: "POST", auth: false, body: JSON.stringify({ email, password }) },
      clean
    );
    await setStoredToken(res.access_token);
    await setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
  }, []);

  const logout = useCallback(async () => {
    clearApiCache();
    await setStoredToken(null);
    await setStoredUser(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      serverUrl,
      setupRequired,
      loading,
      checkServer,
      login,
      setup,
      logout,
    }),
    [user, serverUrl, setupRequired, loading, checkServer, login, setup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

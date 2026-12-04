import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { clearApiCache } from "../api/cache";
import {
  ApiError,
  apiRequest,
  getStoredToken,
  getStoredUser,
  onUnauthorized,
  setStoredToken,
  setStoredUser,
} from "../api/client";
import type { AdminUser } from "../api/types";

export type { AdminUser };

interface AuthContextValue {
  user: AdminUser | null;
  setupRequired: boolean;
  loading: boolean;
  offline: boolean;
  login: (email: string, password: string) => Promise<void>;
  setup: (email: string, password: string) => Promise<void>;
  refreshStatus: () => Promise<boolean>;
  retryAuth: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const hasSavedAuth = Boolean(getStoredToken() && getStoredUser<AdminUser>());
  const [user, setUser] = useState<AdminUser | null>(() =>
    getStoredToken() ? getStoredUser<AdminUser>() : null
  );
  const [setupRequired, setSetupRequired] = useState(false);
  const [loading, setLoading] = useState(!hasSavedAuth);
  const [offline, setOffline] = useState(false);
  const sessionGenRef = useRef(0);
  const verifyAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return onUnauthorized(() => {
      sessionGenRef.current += 1;
      verifyAbortRef.current?.abort();
      setStoredToken(null);
      setStoredUser(null);
      setUser(null);
      setOffline(false);
    });
  }, []);

  const refreshStatus = useCallback(async (): Promise<boolean> => {
    const status = await apiRequest<{ setup_required: boolean }>(
      "/api/admin/auth/status",
      { auth: false }
    );
    setSetupRequired(status.setup_required);
    setOffline(false);
    return status.setup_required;
  }, []);

  const verifySession = useCallback(async () => {
    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    const gen = sessionGenRef.current;

    try {
      const status = await apiRequest<{ setup_required: boolean }>(
        "/api/admin/auth/status",
        { auth: false, signal: controller.signal }
      );
      if (gen !== sessionGenRef.current) return;
      setSetupRequired(status.setup_required);
      setOffline(false);
      if (status.setup_required) {
        clearApiCache();
        setStoredToken(null);
        setStoredUser(null);
        setUser(null);
      } else if (getStoredToken()) {
        const me = await apiRequest<AdminUser>("/api/admin/auth/me", {
          signal: controller.signal,
        });
        if (gen !== sessionGenRef.current) return;
        setStoredUser(me);
        setUser(me);
      }
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (gen !== sessionGenRef.current) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearApiCache();
        setStoredToken(null);
        setStoredUser(null);
        setUser(null);
        setOffline(false);
      } else if (err instanceof ApiError && err.isNetworkError) {
        setOffline(true);
      }
    } finally {
      if (gen === sessionGenRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    verifySession();
    return () => {
      verifyAbortRef.current?.abort();
    };
  }, [verifySession]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }), auth: false }
    );
    sessionGenRef.current += 1;
    verifyAbortRef.current?.abort();
    clearApiCache();
    setStoredToken(res.access_token);
    setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
    setOffline(false);
    setLoading(false);
  }, []);

  const setup = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/setup",
      { method: "POST", body: JSON.stringify({ email, password }), auth: false }
    );
    sessionGenRef.current += 1;
    verifyAbortRef.current?.abort();
    clearApiCache();
    setStoredToken(res.access_token);
    setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
    setOffline(false);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    sessionGenRef.current += 1;
    verifyAbortRef.current?.abort();
    clearApiCache();
    setStoredToken(null);
    setStoredUser(null);
    setUser(null);
    setOffline(false);
    setLoading(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      setupRequired,
      loading,
      offline,
      login,
      setup,
      refreshStatus,
      retryAuth: verifySession,
      logout,
    }),
    [
      user,
      setupRequired,
      loading,
      offline,
      login,
      setup,
      refreshStatus,
      verifySession,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

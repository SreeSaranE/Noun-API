import React, { createContext, useContext, useEffect, useState } from "react";
import {
  ApiError,
  apiRequest,
  getStoredToken,
  getStoredUser,
  setStoredToken,
  setStoredUser,
} from "../api/client";

export interface AdminUser {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
}

interface AuthContextValue {
  user: AdminUser | null;
  setupRequired: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  setup: (email: string, password: string) => Promise<void>;
  refreshStatus: () => Promise<boolean>;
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

  useEffect(() => {
    const handleUnauthorized = () => {
      setStoredToken(null);
      setStoredUser(null);
      setUser(null);
    };
    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", handleUnauthorized);
  }, []);

  async function refreshStatus(): Promise<boolean> {
    const status = await apiRequest<{ setup_required: boolean }>("/api/admin/auth/status");
    setSetupRequired(status.setup_required);
    return status.setup_required;
  }

  useEffect(() => {
    async function init() {
      try {
        const status = await apiRequest<{ setup_required: boolean }>("/api/admin/auth/status");
        setSetupRequired(status.setup_required);
        if (status.setup_required) {
          setStoredToken(null);
          setStoredUser(null);
          setUser(null);
        } else if (getStoredToken()) {
          const me = await apiRequest<AdminUser>("/api/admin/auth/me");
          setStoredUser(me);
          setUser(me);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setStoredToken(null);
          setStoredUser(null);
          setUser(null);
        }
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  async function login(email: string, password: string) {
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) }
    );
    setStoredToken(res.access_token);
    setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
  }

  async function setup(email: string, password: string) {
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/setup",
      { method: "POST", body: JSON.stringify({ email, password }) }
    );
    setStoredToken(res.access_token);
    setStoredUser(res.user);
    setUser(res.user);
    setSetupRequired(false);
  }

  function logout() {
    setStoredToken(null);
    setStoredUser(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, setupRequired, loading, login, setup, refreshStatus, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

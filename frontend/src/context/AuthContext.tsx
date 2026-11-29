import React, { createContext, useContext, useEffect, useState } from "react";
import { apiRequest, getStoredToken, setStoredToken } from "../api/client";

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
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const handleUnauthorized = () => setUser(null);
    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", handleUnauthorized);
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const status = await apiRequest<{ setup_required: boolean }>("/api/admin/auth/status");
        setSetupRequired(status.setup_required);
        if (!status.setup_required && getStoredToken()) {
          const me = await apiRequest<AdminUser>("/api/admin/auth/me");
          setUser(me);
        }
      } catch {
        setStoredToken(null);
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
    setUser(res.user);
    setSetupRequired(false);
  }

  async function setup(email: string, password: string) {
    const res = await apiRequest<{ access_token: string; user: AdminUser }>(
      "/api/admin/auth/setup",
      { method: "POST", body: JSON.stringify({ email, password }) }
    );
    setStoredToken(res.access_token);
    setUser(res.user);
    setSetupRequired(false);
  }

  function logout() {
    setStoredToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, setupRequired, loading, login, setup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { UserRole } from "@prisma/client";

export interface AuthUser {
  userId: string;
  username: string;
  name: string;
  role: UserRole;
}

export interface ActiveShiftInfo {
  id: string;
  openedAt: string;
  openingFloat: number;
  status: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  activeShift: ActiveShiftInfo | null;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  activeShift: null,
  loading: true,
  refreshAuth: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeShift, setActiveShift] = useState<ActiveShiftInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setActiveShift(data.activeShift);
      } else {
        setUser(null);
        setActiveShift(null);
      }
    } catch {
      setUser(null);
      setActiveShift(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setActiveShift(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, activeShift, loading, refreshAuth, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

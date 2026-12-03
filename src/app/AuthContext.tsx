import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LocalSession } from '../domain/types';
import {
  authProvider,
  type AuthSessionStatus,
  type SetupAdminInput,
} from '../services/AuthProvider';

interface AuthContextValue {
  loading: boolean;
  hasAnyUser: boolean;
  session: LocalSession | null;
  sessionExpired: boolean;
  expiredIdentifier?: string;
  setupFirstAdmin: (input: SetupAdminInput) => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProviderContext: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<AuthSessionStatus>({
    hasAnyUser: false,
    session: null,
    expired: false,
  });

  const refreshSession = useCallback(async () => {
    try {
      const next = await authProvider.getSessionStatus();
      setStatus(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Verifica expiração da sessão periodicamente (a cada 60s) e ao retornar à aba
  useEffect(() => {
    const check = () => {
      void refreshSession();
    };
    const interval = window.setInterval(check, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshSession]);

  const setupFirstAdmin = useCallback(async (input: SetupAdminInput) => {
    const session = await authProvider.setupFirstAdmin(input);
    setStatus({ hasAnyUser: true, session, expired: false });
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const session = await authProvider.login(identifier, password);
    setStatus({ hasAnyUser: true, session, expired: false });
  }, []);

  const logout = useCallback(async () => {
    await authProvider.logout();
    setStatus((prev) => ({ ...prev, session: null, expired: false }));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        hasAnyUser: status.hasAnyUser,
        session: status.session,
        sessionExpired: status.expired,
        expiredIdentifier: status.expiredIdentifier,
        setupFirstAdmin,
        login,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProviderContext.');
  }
  return ctx;
}

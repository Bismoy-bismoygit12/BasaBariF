import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, setSessionToken, getSessionToken, isWeb } from './api';

export type Role = 'HOMEOWNER' | 'TENANT' | 'ADMIN';

export interface SessionUser {
  id: string;
  fullName: string;
  email: string | null;
  phone?: string | null;
  phoneNormalized?: string | null;
  role: Role;
  status: string;
  language: 'EN' | 'BN';
  /** Homeowner signed up but has not confirmed their email yet (only when the email gateway is on). */
  emailVerificationRequired?: boolean;
}

interface SessionContextValue {
  user: SessionUser | null;
  booting: boolean;
  /** Call after a login/register/invite response: stores the native token and the user. */
  signIn: (user: SessionUser, token?: string | null) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: SessionUser | null) => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function homePathForRole(role: Role): '/homeowner' | '/tenant' | '/admin' {
  if (role === 'HOMEOWNER') return '/homeowner';
  if (role === 'TENANT') return '/tenant';
  return '/admin';
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);

  const refresh = useCallback(async () => {
    try {
      if (!isWeb && !(await getSessionToken())) {
        setUser(null);
        return;
      }
      const res = await api.get<{ user: SessionUser | null }>('/auth/me');
      setUser(res.user ?? null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await setSessionToken(null);
      }
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setBooting(false));
  }, [refresh]);

  const signIn = useCallback(async (nextUser: SessionUser, token?: string | null) => {
    if (!isWeb) {
      if (!token) {
        throw new ApiError(500, 'NO_SESSION_TOKEN', 'The server did not return a session for this device.');
      }
      await setSessionToken(token);
    }
    setUser(nextUser);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout', {});
    } catch {
      // The local session is cleared even if the server cannot be reached.
    }
    await setSessionToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, booting, signIn, signOut, refresh, setUser }),
    [user, booting, signIn, signOut, refresh],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

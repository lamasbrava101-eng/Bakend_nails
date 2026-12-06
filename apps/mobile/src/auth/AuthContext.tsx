import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { registerAuthHandlers } from '@/api/client';
import {
  clearSessionStorage,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  saveSession,
  saveUser,
} from '@/auth/storage';
import { env } from '@/config/env';
import { unregisterPushNotifications } from '@/lib/pushNotifications';
import type { AuthSession, AuthUser } from '@/types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  signIn: (session: AuthSession) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  updateUser: (user: AuthUser) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

/**
 * Lectura del almacenamiento seguro con límite de tiempo. En Expo Go (Android) SecureStore a veces nunca
 * responde: sin este límite la app se quedaba en el spinner inicial para siempre. Si vence, se sigue sin
 * sesión (pantalla de login).
 */
const STORAGE_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const id = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      () => {
        clearTimeout(id);
        resolve(fallback);
      },
    );
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  const applySession = useCallback((session: AuthSession | null) => {
    if (session) {
      setAccessToken(session.accessToken);
      setUser(session.user);
      tokenRef.current = session.accessToken;
    } else {
      setAccessToken(null);
      setUser(null);
      tokenRef.current = null;
    }
  }, []);

  useEffect(() => {
    registerAuthHandlers({
      getAccessToken: () => tokenRef.current,
      setSession: (session) => applySession(session),
      clearSession: () => applySession(null),
    });
  }, [applySession]);

  // Bootstrap: carga local inmediata y refresh en segundo plano (con timeout) para no bloquear la UI
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      let storedAccess: string | null = null;
      let storedRefresh: string | null = null;
      let storedUser: AuthUser | null = null;
      // Fase 1 (local): siempre termina liberando la UI, pase lo que pase
      try {
        [storedAccess, storedRefresh, storedUser] = await Promise.all([
          withTimeout(getAccessToken(), STORAGE_TIMEOUT_MS, null),
          withTimeout(getRefreshToken(), STORAGE_TIMEOUT_MS, null),
          withTimeout(getStoredUser(), STORAGE_TIMEOUT_MS, null),
        ]);
        if (cancelled) return;
        if (storedAccess && storedUser) {
          setAccessToken(storedAccess);
          setUser(storedUser);
          tokenRef.current = storedAccess;
        } else {
          applySession(null);
        }
      } catch {
        if (!cancelled) applySession(null);
      } finally {
        if (!cancelled) setLoading(false);
      }

      // Fase 2 (red): refresco silencioso en segundo plano, nunca bloquea la pantalla.
      // Primero se actualiza el estado en memoria y después SecureStore, sin esperarlo.
      if (cancelled || !storedRefresh) return;
      try {
        const res = await fetchWithTimeout(
          `${env.apiUrl}/auth/refresh`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: storedRefresh }),
          },
          8000,
        );
        if (!res.ok) {
          if (!storedAccess && !cancelled) {
            applySession(null);
            void clearSessionStorage().catch(() => undefined);
          }
          return;
        }
        const json = (await res.json()) as {
          data: { accessToken: string; refreshToken?: string; user: AuthUser };
        };
        const session: AuthSession = {
          accessToken: json.data.accessToken,
          refreshToken: json.data.refreshToken ?? storedRefresh,
          user: json.data.user,
        };
        if (!cancelled) applySession(session);
        void saveSession(session).catch(() => undefined);
      } catch {
        // Sin red o servidor despertando: se mantiene la sesión local si existe
        if (!storedAccess && !cancelled) {
          applySession(null);
          void clearSessionStorage().catch(() => undefined);
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [applySession]);

  const signIn = useCallback(async (session: AuthSession) => {
    // La sesión entra en memoria aunque SecureStore tarde; guardarla tiene su propio límite de tiempo
    applySession(session);
    await withTimeout(saveSession(session), STORAGE_TIMEOUT_MS, undefined);
  }, [applySession]);

  const signOut = useCallback(async () => {
    try {
      // Fase 4.7: este teléfono deja de recibir avisos de esta cuenta (con la sesión aún válida)
      await unregisterPushNotifications();
      const refreshToken = await getRefreshToken();
      if (refreshToken) {
        await fetchWithTimeout(
          `${env.apiUrl}/auth/logout`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
          },
          8000,
        ).catch(() => undefined);
      }
    } finally {
      await clearSessionStorage();
      applySession(null);
    }
  }, [applySession]);

  const refreshSession = useCallback(async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) throw new Error('No hay sesión para refrescar');
    const res = await fetchWithTimeout(
      `${env.apiUrl}/auth/refresh`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      },
      10000,
    );
    if (!res.ok) throw new Error('No se pudo refrescar la sesión');
    const json = (await res.json()) as { data: { accessToken: string; refreshToken?: string; user: AuthUser } };
    const session: AuthSession = {
      accessToken: json.data.accessToken,
      refreshToken: json.data.refreshToken ?? refreshToken,
      user: json.data.user,
    };
    await saveSession(session);
    applySession(session);
  }, [applySession]);

  const updateUser = useCallback(async (nextUser: AuthUser) => {
    await saveUser(nextUser);
    setUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      loading,
      isAuthenticated: !!user && !!accessToken,
      signIn,
      signOut,
      refreshSession,
      updateUser,
    }),
    [user, accessToken, loading, signIn, signOut, refreshSession, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}

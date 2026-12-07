import { env } from '@/config/env';
import {
  clearSessionStorage,
  getAccessToken,
  getRefreshToken,
  saveSession,
} from '@/auth/storage';
import type { AuthSession, AuthUser } from '@/types/auth';

export type AuthHandlers = {
  getAccessToken: () => string | null;
  setSession: (session: AuthSession) => void;
  clearSession: () => void;
};

let handlers: AuthHandlers | null = null;
let refreshPromise: Promise<AuthSession | null> | null = null;

/**
 * Ninguna petición puede quedarse colgada: sin respuesta en este tiempo se aborta y la pantalla muestra el error.
 * 30 s cubre el arranque en frío de Render gratis; react-query reintenta una vez. La reserva y el comprobante
 * pasan por OCR en el servidor y tienen más margen.
 */
export const API_TIMEOUT_MS = 30_000;
const SLOW_REQUEST_TIMEOUT_MS = 120_000;
export const TIMEOUT_MESSAGE =
  'El servidor tardó demasiado en responder. Si no se usaba hace rato puede estar despertando: espera unos segundos e inténtalo de nuevo.';

class RequestTimeoutError extends Error {}

async function fetchWithTimeout(url: string, init: RequestInit | undefined, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) throw new RequestTimeoutError(TIMEOUT_MESSAGE);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function timeoutFor(path: string, init?: RequestInit): number {
  const method = (init?.method ?? 'GET').toUpperCase();
  const slow = method === 'POST' && (/^\/appointments\/?$/.test(path) || /\/voucher\/?$/.test(path) || /\/design-photos\/?$/.test(path));
  return slow ? SLOW_REQUEST_TIMEOUT_MS : API_TIMEOUT_MS;
}

export function registerAuthHandlers(h: AuthHandlers): void {
  handlers = h;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const INVALID_CREDENTIALS_MESSAGE = 'Correo o contraseña incorrectos';
export const EMAIL_IN_USE_MESSAGE =
  'Este correo ya está registrado. Inicia sesión o usa "¿Olvidaste tu contraseña?".';

/** Errores cuyo mensaje de la API ya está escrito para la usuaria (en español): se muestran tal cual. */
const USER_FACING_CODES = new Set(['MAIL_UNAVAILABLE']);

export function translateApiMessage(message: string | undefined | null, status?: number): string {
  const raw = (message || '').trim();
  const m = raw.toLowerCase();

  if (!raw) return 'Ocurrió un problema. Por favor, inténtalo de nuevo.';

  if (m.includes('service not found') || m.includes('servicio no encontrado')) {
    return 'El servicio seleccionado se actualizó o ya no está disponible. Por favor vuelve al catálogo para elegirlo nuevamente.';
  }
  if (
    m.includes('appointment overlaps') ||
    m.includes('slot not available') ||
    m.includes('not available') ||
    m.includes('horario no disponible') ||
    m.includes('solapa')
  ) {
    return 'El horario seleccionado ya no está disponible. Por favor elige otro horario.';
  }
  // Registro con un correo que ya tiene cuenta (409 "Email already in use")
  if (m.includes('email already in use') || m.includes('email already registered')) {
    return EMAIL_IN_USE_MESSAGE;
  }
  if (m.includes('outside working hours')) {
    return 'El horario seleccionado está fuera del horario de atención. Por favor elige otro horario.';
  }
  // Login con correo o contraseña equivocados (401 INVALID_CREDENTIALS): no es una sesión vencida.
  if (m.includes('invalid credentials')) {
    return INVALID_CREDENTIALS_MESSAGE;
  }
  if (m.includes('invalid or expired access token') || m.includes('missing or invalid authorization header') || m.includes('invalid token')) {
    return 'Tu sesión expiró o no es válida. Por favor inicia sesión nuevamente.';
  }
  if (m.includes('missing refresh token') || m.includes('invalid refresh token')) {
    return 'Tu sesión ya no es válida. Por favor inicia sesión nuevamente.';
  }
  if (m.includes('network request failed') || m.includes('failed to fetch') || m.includes('network error')) {
    return 'No pudimos conectarnos con el servidor. Verifica tu conexión e inténtalo nuevamente.';
  }
  if (m.includes('invalid date') || m.includes('invalid duration')) {
    return 'Los datos seleccionados no son válidos. Por favor revisa la fecha u horario e inténtalo nuevamente.';
  }
  if (m.includes('invalid startat')) {
    return 'El horario seleccionado no es válido. Por favor elige otro horario.';
  }
  if (raw.toLowerCase().startsWith('comprobante inválido')) {
    return raw; // ya es claro y en español
  }
  if (status === 401) return 'Tu sesión expiró o no es válida. Por favor inicia sesión nuevamente.';
  if (status === 403) return 'No tienes permisos para realizar esta acción.';
  if (status === 404) return 'No encontramos la información solicitada. Por favor inténtalo nuevamente.';
  if (typeof status === 'number' && status >= 500) return 'Tuvimos un inconveniente en el servidor. Por favor inténtalo en unos momentos.';

  // Evitar mostrar mensajes técnicos crudos en inglés cuando sea posible
  if (/^[a-z0-9 _.-]+$/i.test(raw) && /[a-z]/i.test(raw) && !/[áéíóúñü¿¡]/i.test(raw) && raw.split(' ').length <= 6) {
    return 'Ocurrió un problema al procesar tu solicitud. Por favor inténtalo nuevamente.';
  }

  return raw;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const json = (await res.json()) as { error?: { message?: string; code?: string; details?: unknown } };
    const raw = json?.error?.message;
    const code = json?.error?.code;
    const message =
      code === 'INVALID_CREDENTIALS'
        ? INVALID_CREDENTIALS_MESSAGE
        : code && USER_FACING_CODES.has(code) && raw
          ? raw
          : translateApiMessage(raw, res.status);
    return new ApiError(
      message,
      res.status,
      code,
      json?.error?.details,
    );
  } catch {
    return new ApiError(translateApiMessage(undefined, res.status), res.status);
  }
}

async function doRefresh(): Promise<AuthSession | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const storedRefresh = handlers?.getAccessToken ? await getRefreshToken() : await getRefreshToken();
      const refreshToken = storedRefresh ?? (await getRefreshToken());
      if (!refreshToken) return null;

      const res = await fetchWithTimeout(
        `${env.apiUrl}/auth/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        },
        API_TIMEOUT_MS,
      );
      if (!res.ok) return null;
      const json = (await res.json()) as { data: { accessToken: string; refreshToken?: string; user: AuthUser } };
      const session: AuthSession = {
        accessToken: json.data.accessToken,
        refreshToken: json.data.refreshToken ?? refreshToken,
        user: json.data.user,
      };
      await saveSession(session);
      handlers?.setSession(session);
      return session;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const url = path.startsWith('http') ? path : `${env.apiUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const buildHeaders = (token: string | null) => {
    const headers = new Headers(init?.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  };

  try {
    const token = handlers?.getAccessToken() ?? (await getAccessToken());
    const timeoutMs = timeoutFor(path, init);
    let res = await fetchWithTimeout(url, { ...init, headers: buildHeaders(token) }, timeoutMs);

    const isAuthPath = path.startsWith('/auth/') || path.includes('/auth/');
    if (res.status === 401 && !isAuthPath) {
      const session = await doRefresh();
      if (session) {
        res = await fetchWithTimeout(url, { ...init, headers: buildHeaders(session.accessToken) }, timeoutMs);
      } else {
        handlers?.clearSession();
        void clearSessionStorage().catch(() => undefined);
      }
    }

    return res;
  } catch (e) {
    if (e instanceof RequestTimeoutError) throw new ApiError(TIMEOUT_MESSAGE, 0, 'TIMEOUT');
    const raw = e instanceof Error ? e.message : String(e);
    throw new ApiError(translateApiMessage(raw || 'Network request failed', 0), 0, 'NETWORK_ERROR');
  }
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await apiFetch(path, { ...init, headers });
  if (!res.ok) {
    throw await parseError(res);
  }
  if (res.status === 204) return null as T;
  const json = (await res.json()) as { data?: T } | T;
  if (json && typeof json === 'object' && 'data' in (json as object)) {
    return (json as { data: T }).data;
  }
  return json as T;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function apiPut<T>(path: string, body?: unknown): Promise<T> {
  return apiJson<T>(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return apiJson<T>(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function apiGet<T>(path: string): Promise<T> {
  return apiJson<T>(path, { method: 'GET' });
}

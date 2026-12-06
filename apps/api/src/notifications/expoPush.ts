/**
 * Envío de notificaciones push con el servicio de Expo (fase 4.7), sin librerías: un POST con fetch.
 * https://docs.expo.dev/push-notifications/sending-notifications/
 *
 *  - Máximo 100 mensajes por pedido (límite de Expo); se parte en grupos.
 *  - Cada mensaje devuelve un "ticket": status "ok" o "error" (por ejemplo details.error = "DeviceNotRegistered").
 *  - Con EXPO_ACCESS_TOKEN (opcional, si se activa "Enhanced Security for Push" en Expo) se envía como Bearer.
 *  - En pruebas nunca sale a la red: sin un fetch inyectado (setPushFetch) no se envía nada.
 */
import { env } from '../config/env.js';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_PER_REQUEST = 100;
const TIMEOUT_MS = 5_000;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
}

export interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
let injectedFetch: FetchLike | null = null;

/** Solo para pruebas: reemplaza fetch (null vuelve al de verdad, que en NODE_ENV=test no se usa). */
export function setPushFetch(f: FetchLike | null): void {
  injectedFetch = f;
}

function pushFetch(): FetchLike | null {
  if (injectedFetch) return injectedFetch;
  if (env.nodeEnv === 'test') return null;
  return (url, init) => fetch(url, init);
}

/**
 * Envía los mensajes y devuelve un ticket por mensaje, en el mismo orden.
 * Lanza si el servicio no responde o responde un error general (quien llama decide qué hacer).
 */
export async function sendExpoPush(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]> {
  const doFetch = pushFetch();
  if (!doFetch || messages.length === 0) return [];
  const tickets: ExpoPushTicket[] = [];
  for (let i = 0; i < messages.length; i += MAX_PER_REQUEST) {
    const chunk = messages.slice(i, i + MAX_PER_REQUEST);
    const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    const res = await doFetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(chunk),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => null)) as { data?: ExpoPushTicket[]; errors?: unknown } | null;
    if (!res.ok || !json || !Array.isArray(json.data)) {
      throw new Error(`Expo push respondió ${res.status}`);
    }
    tickets.push(...json.data);
  }
  return tickets;
}

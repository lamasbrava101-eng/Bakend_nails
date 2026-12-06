/**
 * Fase 4.7: avisar a la clienta cuando la manicurista o la admin aprueba o rechaza su anticipo.
 *
 *  1. Se guarda el aviso en la BD (la app lo muestra hasta que la clienta abre la cita). Funciona en Expo Go.
 *  2. Si la clienta tiene teléfonos registrados (APK / development build), se envía un push por Expo.
 *
 * Nada de esto puede hacer fallar la aprobación: cualquier error solo queda en el log, sin datos personales
 * (ni tokens, ni nombres, ni teléfonos).
 */
import { notificationsRepo, type NotificationKind } from '../repositories/notifications.repo.js';
import { sendExpoPush, type ExpoPushMessage } from '../notifications/expoPush.js';
import type { AppointmentRecord } from '../types/index.js';

/** Canal de Android que crea la app para estos avisos (debe coincidir con la app). */
export const ANDROID_CHANNEL_ID = 'appointment-updates';

const dayFmt = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hour12: false });

/** "Soft Gel + Pedicure · sáb 6 dic 09:00" */
export function appointmentSummary(appt: Pick<AppointmentRecord, 'items' | 'serviceName' | 'startAt'>): string {
  const services = appt.items?.length ? appt.items.map((i) => i.serviceName).join(' + ') : appt.serviceName;
  const start = new Date(appt.startAt);
  return `${services} · ${dayFmt.format(start).replace(/\./g, '')} ${timeFmt.format(start)}`;
}

export function noticeText(kind: NotificationKind, appt: Pick<AppointmentRecord, 'items' | 'serviceName' | 'startAt'>) {
  return kind === 'CONFIRMED'
    ? { title: '🎉 ¡Tu cita fue confirmada!', body: appointmentSummary(appt) }
    : { title: 'Tu comprobante no fue aprobado', body: 'Revisa tu cita.' };
}

function log(msg: string, e?: unknown) {
  // eslint-disable-next-line no-console
  console.error(`[avisos] ${msg}`, e instanceof Error ? e.message : '');
}

export async function notifyAppointmentReview(appt: AppointmentRecord, kind: NotificationKind): Promise<void> {
  // Citas antiguas de invitadas (sin cuenta): no hay a quién avisar dentro de la app
  if (!appt.clientId) return;
  let notificationId: string;
  try {
    notificationId = (await notificationsRepo.create(appt.clientId, appt.id, kind)).id;
  } catch (e) {
    log('no se pudo guardar el aviso', e);
    return;
  }

  try {
    const tokens = await notificationsRepo.activeTokens(appt.clientId);
    if (tokens.length === 0) return;
    const { title, body } = noticeText(kind, appt);
    const messages: ExpoPushMessage[] = tokens.map((to) => ({
      to,
      title,
      body,
      sound: 'default',
      priority: 'high',
      channelId: ANDROID_CHANNEL_ID,
      // La app abre el detalle de esta cita al tocar la notificación
      data: { type: 'appointment-review', kind, appointmentId: appt.id },
    }));
    const tickets = await sendExpoPush(messages);
    const dead = tickets
      .map((t, i) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? tokens[i] : null))
      .filter((t): t is string => Boolean(t));
    const now = new Date();
    if (dead.length) await notificationsRepo.disableTokens(dead, now);
    const failed = tickets.filter((t) => t.status === 'error').length;
    if (failed) log(`${failed} de ${tickets.length} envíos push rechazados por Expo`);
    if (tickets.some((t) => t.status === 'ok')) await notificationsRepo.markPushSent(notificationId, now);
  } catch (e) {
    log('falló el envío push', e);
  }
}

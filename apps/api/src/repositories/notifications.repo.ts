/**
 * Fase 4.7: avisos a la clienta (cita confirmada / comprobante rechazado) y sus Expo push tokens.
 */
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUuid } from '../db/mappers.js';

export type NotificationKind = 'CONFIRMED' | 'REJECTED';

export interface ClientNotificationRecord {
  id: string;
  appointmentId: string;
  kind: NotificationKind;
  notifiedAt: string;
  seenAt: string | null;
  appointment: { serviceName: string; services: string[]; startAt: string; status: string };
}

export interface PushTokenRecord {
  id: string;
  token: string;
  platform: 'ios' | 'android';
  active: boolean;
}

export const notificationsRepo = {
  async create(userId: string, appointmentId: string, kind: NotificationKind): Promise<{ id: string }> {
    return getPrisma().appointmentNotification.create({ data: { userId, appointmentId, kind }, select: { id: true } });
  },

  async markPushSent(id: string, at: Date): Promise<void> {
    await getPrisma().appointmentNotification.updateMany({ where: { id }, data: { pushSentAt: at } });
  },

  /** Avisos aún no vistos de la usuaria, del más nuevo al más viejo. */
  async listUnseen(userId: string): Promise<ClientNotificationRecord[]> {
    const rows = await getPrisma().appointmentNotification.findMany({
      where: { userId, seenAt: null, appointment: { deletedAt: null } },
      orderBy: { notifiedAt: 'desc' },
      include: {
        appointment: {
          select: { serviceName: true, startAt: true, status: true, items: { orderBy: { sortOrder: 'asc' }, select: { serviceName: true } } },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      appointmentId: r.appointmentId,
      kind: r.kind as NotificationKind,
      notifiedAt: iso(r.notifiedAt),
      seenAt: isoOrNull(r.seenAt),
      appointment: {
        serviceName: r.appointment.serviceName,
        services: r.appointment.items.length ? r.appointment.items.map((i) => i.serviceName) : [r.appointment.serviceName],
        startAt: iso(r.appointment.startAt),
        status: r.appointment.status,
      },
    }));
  },

  /** Marca como vistos los avisos de esa cita (solo los de la usuaria). Devuelve cuántos cambió. */
  async markSeen(userId: string, appointmentId: string, at: Date): Promise<number> {
    if (!isUuid(appointmentId)) return 0;
    const { count } = await getPrisma().appointmentNotification.updateMany({
      where: { userId, appointmentId, seenAt: null },
      data: { seenAt: at },
    });
    return count;
  },

  // ───────── Push tokens ─────────

  /**
   * Registra (o reactiva) el token para esta usuaria. Un token es de un teléfono: si antes era de otra cuenta
   * (cerró sesión sin avisar y entró otra), pasa a la cuenta actual, para que nadie reciba avisos ajenos.
   */
  async upsertToken(userId: string, token: string, platform: 'ios' | 'android'): Promise<PushTokenRecord> {
    const row = await getPrisma().pushToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, active: true, disabledAt: null },
    });
    return { id: row.id, token: row.token, platform: row.platform as 'ios' | 'android', active: row.active };
  },

  /** Desactiva el token solo si es de esta usuaria. false si no existe o es de otra. */
  async disableOwnToken(userId: string, token: string, at: Date): Promise<boolean> {
    const { count } = await getPrisma().pushToken.updateMany({
      where: { userId, token, active: true },
      data: { active: false, disabledAt: at },
    });
    if (count === 1) return true;
    // Ya estaba desactivado (cerrar sesión dos veces): también es "suyo"
    return (await getPrisma().pushToken.count({ where: { userId, token } })) === 1;
  },

  async activeTokens(userId: string): Promise<string[]> {
    const rows = await getPrisma().pushToken.findMany({ where: { userId, active: true }, select: { token: true } });
    return rows.map((r) => r.token);
  },

  /** Tokens que Expo dio por inválidos (DeviceNotRegistered). */
  async disableTokens(tokens: string[], at: Date): Promise<void> {
    if (tokens.length === 0) return;
    await getPrisma().pushToken.updateMany({ where: { token: { in: tokens } }, data: { active: false, disabledAt: at } });
  },
};

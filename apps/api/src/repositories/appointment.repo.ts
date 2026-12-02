/**
 * Citas y bitácora sobre PostgreSQL (P4).
 *
 * Reglas:
 *  - RN-04: la restricción EXCLUDE "appointments_no_overlap" es el árbitro final. `create` traduce
 *    su violación (23P01) a 409 APPOINTMENT_OVERLAP; el chequeo previo del servicio solo da un error temprano.
 *  - Cambios de estado con `transition`: un `updateMany` condicionado al estado de origen.
 *    Si dos personas aprueban/cancelan a la vez, solo una cambia la fila (count = 1); nunca "leer y luego escribir".
 *  - Expiración y recordatorios también son `updateMany` condicionados: seguros con varias instancias.
 *  - Devuelve los mismos tipos que el store en memoria (Decimal -> number, Date -> ISO).
 */
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isOverlapViolation, isUuid, isWriteConflict, num } from '../db/mappers.js';
import { AppError } from '../utils/errors.js';
import type { Prisma, Appointment, AppointmentLog } from '../generated/prisma/client.js';
import type { AppointmentLogRecord, AppointmentRecord, AppointmentStatus } from '../types/index.js';

export const ACTIVE_STATUSES: AppointmentStatus[] = ['PENDING_PAYMENT', 'CONFIRMED'];

/** Intentos del INSERT de una cita ante deadlock (P2034) antes de responder 409. */
const CREATE_MAX_ATTEMPTS = 4;

function toRecord(a: Appointment): AppointmentRecord {
  return {
    id: a.id,
    clientId: a.clientId,
    clientName: a.clientName,
    clientPhone: a.clientPhone,
    clientEmail: a.clientEmail,
    serviceId: a.serviceId,
    serviceName: a.serviceName,
    length: a.length,
    effectIds: a.effectIds,
    includeRemoval: a.includeRemoval,
    startAt: iso(a.startAt),
    endAt: iso(a.endAt),
    durationMin: a.durationMin,
    priceTotal: num(a.priceTotal),
    status: a.status,
    voucherUrl: null, // la firma la pone la capa HTTP (presentAppointments)
    voucherPath: a.voucherPath,
    voucherUploadedAt: isoOrNull(a.voucherUploadedAt),
    remindedAt: isoOrNull(a.remindedAt),
    reminder1hSentAt: isoOrNull(a.reminder1hSentAt),
    reminder1hStatus: a.reminder1hStatus,
    workNotes: a.workNotes,
    attendedShift: a.attendedShift,
    attendedAt: isoOrNull(a.attendedAt),
    completedByUserId: a.completedByUserId,
    completedByRole: a.completedByRole === 'CLIENT' ? null : a.completedByRole,
    createdAt: iso(a.createdAt),
    deletedAt: isoOrNull(a.deletedAt),
  };
}

function toLogRecord(l: AppointmentLog): AppointmentLogRecord {
  return { id: l.id, appointmentId: l.appointmentId, note: l.note, createdAt: iso(l.createdAt) };
}

function parseBound(value: string, endOfDay: boolean): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(value + (endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'));
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/** Campos que un cambio de estado puede escribir junto con el nuevo estado. */
export interface AppointmentPatch {
  status?: AppointmentStatus;
  voucherPath?: string | null;
  voucherUploadedAt?: string | null;
  workNotes?: string | null;
  attendedShift?: string | null;
  attendedAt?: string | null;
  completedByUserId?: string | null;
  completedByRole?: 'ADMIN' | 'MANICURIST' | null;
}

function toData(p: AppointmentPatch): Prisma.AppointmentUncheckedUpdateManyInput {
  const d: Prisma.AppointmentUncheckedUpdateManyInput = {};
  if (p.status !== undefined) d.status = p.status;
  if (p.voucherPath !== undefined) d.voucherPath = p.voucherPath;
  if (p.voucherUploadedAt !== undefined) d.voucherUploadedAt = p.voucherUploadedAt ? new Date(p.voucherUploadedAt) : null;
  if (p.workNotes !== undefined) d.workNotes = p.workNotes;
  if (p.attendedShift !== undefined) d.attendedShift = p.attendedShift;
  if (p.attendedAt !== undefined) d.attendedAt = p.attendedAt ? new Date(p.attendedAt) : null;
  if (p.completedByUserId !== undefined) d.completedByUserId = p.completedByUserId;
  if (p.completedByRole !== undefined) d.completedByRole = p.completedByRole;
  return d;
}

export interface NewAppointment {
  clientId: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  serviceId: string;
  serviceName: string;
  length: AppointmentRecord['length'];
  effectIds: string[];
  includeRemoval: boolean;
  startAt: Date;
  endAt: Date;
  durationMin: number;
  priceTotal: number;
  depositAmount: number;
  id: string;
  accessTokenHash: string;
  voucherPath: string | null;
  voucherUploadedAt: Date | null;
}

export const appointmentRepo = {
  async list(filter?: { status?: AppointmentStatus; from?: string; to?: string }): Promise<AppointmentRecord[]> {
    const where: Prisma.AppointmentWhereInput = { deletedAt: null };
    if (filter?.status) where.status = filter.status;
    const from = filter?.from ? parseBound(filter.from, false) : null;
    const to = filter?.to ? parseBound(filter.to, true) : null;
    if (from || to) where.startAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    const rows = await getPrisma().appointment.findMany({ where, orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }] });
    return rows.map(toRecord);
  },

  /** Todas las citas vigentes (para el historial de clientas en el panel). */
  async listAll(): Promise<AppointmentRecord[]> {
    return this.list();
  },

  /** Citas activas (PENDING_PAYMENT/CONFIRMED) que se cruzan con [start, end). */
  async listActiveOverlapping(start: Date, end: Date): Promise<AppointmentRecord[]> {
    const rows = await getPrisma().appointment.findMany({
      where: { deletedAt: null, status: { in: ACTIVE_STATUSES }, startAt: { lt: end }, endAt: { gt: start } },
      orderBy: { startAt: 'asc' },
    });
    return rows.map(toRecord);
  },

  /** Citas con clientId de la usuaria, más las antiguas sin clientId (el servicio filtra por correo/teléfono). */
  async listOwnedOrUnassigned(userId: string): Promise<AppointmentRecord[]> {
    const rows = await getPrisma().appointment.findMany({
      where: { deletedAt: null, OR: [{ clientId: userId }, { clientId: null }] },
      orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toRecord);
  },

  async find(id: string): Promise<AppointmentRecord | null> {
    if (!isUuid(id)) return null;
    const a = await getPrisma().appointment.findFirst({ where: { id, deletedAt: null } });
    return a ? toRecord(a) : null;
  },

  /**
   * ¿El token de reserva corresponde a esta cita? Se compara el SHA-256 (la BD nunca guarda el token):
   * con 256 bits aleatorios no hace falta comparación en tiempo constante sobre el hash.
   */
  async hasAccessToken(id: string, tokenHash: string): Promise<boolean> {
    if (!isUuid(id) || !tokenHash) return false;
    const n = await getPrisma().appointment.count({ where: { id, deletedAt: null, accessTokenHash: tokenHash } });
    return n === 1;
  },

  /**
   * RN-04: si la BD detecta un cruce de turnos (23P01) -> 409 APPOINTMENT_OVERLAP.
   *
   * Sin más, varios INSERT simultáneos del mismo turno caen en deadlock (40P01 -> P2034): cada uno espera
   * la fila sin confirmar del otro, y Postgres tarda ~1 s (deadlock_timeout) en abortar a uno.
   * Por eso cada reserva toma antes un bloqueo de transacción (pg_advisory_xact_lock): las reservas
   * simultáneas se ponen en fila, cada una ve confirmada a la anterior y recibe 23P01 al instante.
   * El bloqueo dura lo que el INSERT (milisegundos; el OCR queda fuera) y se libera solo al terminar.
   * La garantía sigue siendo la restricción EXCLUDE; el reintento ante P2034 queda como respaldo.
   */
  async create(input: NewAppointment): Promise<AppointmentRecord> {
    const overlapError = () => new AppError('APPOINTMENT_OVERLAP', 409, 'Appointment overlaps an existing booking');
    for (let attempt = 1; ; attempt++) {
      try {
        const a = await getPrisma().$transaction(async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('nailstudio:appointments:create'))::text AS locked`;
          return tx.appointment.create({ data: { ...input, status: 'PENDING_PAYMENT' } });
        });
        return toRecord(a);
      } catch (e) {
        if (isOverlapViolation(e)) throw overlapError();
        if (isWriteConflict(e)) {
          if (attempt >= CREATE_MAX_ATTEMPTS) throw overlapError();
          await new Promise((r) => setTimeout(r, 10 + Math.random() * 40)); // pequeña espera aleatoria
          continue;
        }
        throw e;
      }
    }
  },

  /**
   * Cambio de estado atómico: solo se aplica si la cita sigue en uno de los estados `from`.
   * Con `logNote`, la nota de bitácora se escribe en la misma transacción.
   * Devuelve null si la cita no existe o ya cambió de estado (el servicio decide 404 o 409).
   */
  async transition(
    id: string,
    from: AppointmentStatus[],
    patch: AppointmentPatch,
    logNote?: string,
  ): Promise<AppointmentRecord | null> {
    if (!isUuid(id)) return null;
    return getPrisma().$transaction(async (tx) => {
      const { count } = await tx.appointment.updateMany({
        where: { id, deletedAt: null, status: { in: from } },
        data: toData(patch),
      });
      if (count === 0) return null;
      if (logNote) await tx.appointmentLog.create({ data: { appointmentId: id, note: logNote } });
      const a = await tx.appointment.findUniqueOrThrow({ where: { id } });
      return toRecord(a);
    });
  },

  /** RN-05: PENDING_PAYMENT sin comprobante creada antes de `cutoff` -> EXPIRED. Devuelve cuántas expiraron. */
  async expirePending(cutoff: Date): Promise<number> {
    const { count } = await getPrisma().appointment.updateMany({
      where: { deletedAt: null, status: 'PENDING_PAYMENT', voucherUploadedAt: null, createdAt: { lt: cutoff } },
      data: { status: 'EXPIRED' },
    });
    return count;
  },

  /** Citas CONFIRMED que empiezan dentro de [from, to] y aún no tienen el recordatorio indicado. */
  async listReminderCandidates(kind: 'email' | 'whatsapp1h', from: Date, to: Date): Promise<AppointmentRecord[]> {
    const rows = await getPrisma().appointment.findMany({
      where: {
        deletedAt: null,
        status: 'CONFIRMED',
        startAt: { gte: from, lte: to },
        ...(kind === 'email' ? { remindedAt: null } : { reminder1hSentAt: null }),
      },
      orderBy: { startAt: 'asc' },
    });
    return rows.map(toRecord);
  },

  /**
   * Reclama el envío de un recordatorio (idempotencia entre ejecuciones e instancias):
   * solo una llamada obtiene `true` por cita; el resto ve la marca ya puesta.
   */
  async claimReminder(kind: 'email' | 'whatsapp1h', id: string, at: Date): Promise<boolean> {
    const { count } = await getPrisma().appointment.updateMany({
      where:
        kind === 'email'
          ? { id, deletedAt: null, status: 'CONFIRMED', remindedAt: null }
          : { id, deletedAt: null, status: 'CONFIRMED', reminder1hSentAt: null },
      data: kind === 'email' ? { remindedAt: at } : { reminder1hSentAt: at, reminder1hStatus: 'SENT' },
    });
    return count === 1;
  },

  /**
   * P6: totales por estado de las citas que EMPIEZAN en [start, end) (UTC). Una sola consulta (GROUP BY).
   * Los montos vuelven como Decimal: el servicio suma sin pasar por float (RN-13).
   */
  async summarizeByStatus(start: Date, end: Date) {
    const rows = await getPrisma().appointment.groupBy({
      by: ['status'],
      where: { deletedAt: null, startAt: { gte: start, lt: end } },
      _count: { _all: true },
      _sum: { depositAmount: true, priceTotal: true },
    });
    return rows.map((r) => ({
      status: r.status as AppointmentStatus,
      count: r._count._all,
      depositSum: r._sum.depositAmount,
      priceSum: r._sum.priceTotal,
    }));
  },

  async logs(id: string): Promise<AppointmentLogRecord[]> {
    if (!isUuid(id)) return [];
    const rows = await getPrisma().appointmentLog.findMany({ where: { appointmentId: id }, orderBy: { seq: 'asc' } });
    return rows.map(toLogRecord);
  },

  async addLog(appointmentId: string, note: string): Promise<AppointmentLogRecord> {
    const l = await getPrisma().appointmentLog.create({ data: { appointmentId, note } });
    return toLogRecord(l);
  },
};

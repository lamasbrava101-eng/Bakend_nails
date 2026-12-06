/**
 * Citas y bitÃ¡cora sobre PostgreSQL (P4).
 *
 * Reglas:
 *  - RN-04: la restricciÃ³n EXCLUDE "appointments_no_overlap" es el Ã¡rbitro final. `create` traduce
 *    su violaciÃ³n (23P01) a 409 APPOINTMENT_OVERLAP; el chequeo previo del servicio solo da un error temprano.
 *  - Cambios de estado con `transition`: un `updateMany` condicionado al estado de origen.
 *    Si dos personas aprueban/cancelan a la vez, solo una cambia la fila (count = 1); nunca "leer y luego escribir".
 *  - ExpiraciÃ³n y recordatorios tambiÃ©n son `updateMany` condicionados: seguros con varias instancias.
 *  - Devuelve los mismos tipos que el store en memoria (Decimal -> number, Date -> ISO).
 */
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isOverlapViolation, isUuid, isWriteConflict, num } from '../db/mappers.js';
import { AppError } from '../utils/errors.js';
import type { Prisma, Appointment, AppointmentDesignPhoto, AppointmentItem, AppointmentLog } from '../generated/prisma/client.js';
import type {
  AppointmentDesignPhotoRecord,
  AppointmentItemRecord,
  AppointmentLogRecord,
  AppointmentRecord,
  AppointmentStatus,
  DesignPreference,
  StoredAppointmentItemRecord,
} from '../types/index.js';

export const ACTIVE_STATUSES: AppointmentStatus[] = ['PENDING_PAYMENT', 'CONFIRMED'];

/** Intentos del INSERT de una cita ante deadlock (P2034) antes de responder 409. */
const CREATE_MAX_ATTEMPTS = 4;

/** Toda lectura de citas trae sus servicios (carrito), en el orden en que se reservaron. */
const WITH_ITEMS = {
  items: {
    orderBy: { sortOrder: 'asc' },
    include: { designPhotos: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
  },
} satisfies Prisma.AppointmentInclude;

type ItemRow = AppointmentItem & { designPhotos?: AppointmentDesignPhoto[] };
type AppointmentRow = Appointment & { items?: ItemRow[] };

function photoRecord(p: AppointmentDesignPhoto): AppointmentDesignPhotoRecord {
  return { id: p.id, storagePath: p.storagePath, createdAt: iso(p.createdAt) };
}

function itemRecord(i: ItemRow): StoredAppointmentItemRecord {
  return {
    id: i.id,
    designNote: i.designNote,
    designPreference: i.designPreference === 'AS_PHOTO' || i.designPreference === 'WITH_CHANGES' ? i.designPreference : null,
    designPhotos: (i.designPhotos ?? []).map(photoRecord),
    serviceId: i.serviceId,
    serviceName: i.serviceName,
    area: i.area,
    length: i.length,
    effectIds: i.effectIds,
    includeRemoval: i.includeRemoval,
    price: num(i.price),
    durationMinMin: i.durationMinMin,
    durationMaxMin: i.durationMaxMin,
  };
}

/** Cita anterior al carrito (sin filas en appointment_items): un Ã­tem armado con sus columnas. */
function legacyItem(a: Appointment): StoredAppointmentItemRecord {
  return {
    id: null,
    designNote: null,
    designPreference: null,
    designPhotos: [],
    serviceId: a.serviceId,
    serviceName: a.serviceName,
    area: 'HANDS',
    length: a.length,
    effectIds: a.effectIds,
    includeRemoval: a.includeRemoval,
    price: num(a.priceTotal),
    durationMinMin: a.durationMinMin ?? a.durationMin,
    durationMaxMin: a.durationMaxMin ?? a.durationMin,
  };
}

function toRecord(a: AppointmentRow): AppointmentRecord {
  const items = a.items && a.items.length > 0 ? a.items.map(itemRecord) : [legacyItem(a)];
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
    durationMinMin: a.durationMinMin ?? a.durationMin,
    durationMaxMin: a.durationMaxMin ?? a.durationMin,
    paymentDeadline: isoOrNull(a.paymentDeadline),
    items,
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
  durationMinMin: number;
  durationMaxMin: number;
  paymentDeadline: Date;
  priceTotal: number;
  depositAmount: number;
  id: string;
  accessTokenHash: string;
  voucherPath: string | null;
  voucherUploadedAt: Date | null;
  /** Servicios de la cita; se insertan en la misma transacciÃ³n que la cita. */
  items: AppointmentItemRecord[];
}

export const appointmentRepo = {
  async list(filter?: { status?: AppointmentStatus; from?: string; to?: string }): Promise<AppointmentRecord[]> {
    const where: Prisma.AppointmentWhereInput = { deletedAt: null };
    if (filter?.status) where.status = filter.status;
    const from = filter?.from ? parseBound(filter.from, false) : null;
    const to = filter?.to ? parseBound(filter.to, true) : null;
    if (from || to) where.startAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    const rows = await getPrisma().appointment.findMany({ where, orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }], include: WITH_ITEMS });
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
      include: WITH_ITEMS,
    });
    return rows.map(toRecord);
  },

  /** Citas con clientId de la usuaria, mÃ¡s las antiguas sin clientId (el servicio filtra por correo/telÃ©fono). */
  async listOwnedOrUnassigned(userId: string): Promise<AppointmentRecord[]> {
    const rows = await getPrisma().appointment.findMany({
      where: { deletedAt: null, OR: [{ clientId: userId }, { clientId: null }] },
      orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }],
      include: WITH_ITEMS,
    });
    return rows.map(toRecord);
  },

  async find(id: string): Promise<AppointmentRecord | null> {
    if (!isUuid(id)) return null;
    const a = await getPrisma().appointment.findFirst({ where: { id, deletedAt: null }, include: WITH_ITEMS });
    return a ? toRecord(a) : null;
  },

  /**
   * Â¿El token de reserva corresponde a esta cita? Se compara el SHA-256 (la BD nunca guarda el token):
   * con 256 bits aleatorios no hace falta comparaciÃ³n en tiempo constante sobre el hash.
   */
  async hasAccessToken(id: string, tokenHash: string): Promise<boolean> {
    if (!isUuid(id) || !tokenHash) return false;
    const n = await getPrisma().appointment.count({ where: { id, deletedAt: null, accessTokenHash: tokenHash } });
    return n === 1;
  },

  /**
   * RN-04: si la BD detecta un cruce de turnos (23P01) -> 409 APPOINTMENT_OVERLAP.
   *
   * Sin mÃ¡s, varios INSERT simultÃ¡neos del mismo turno caen en deadlock (40P01 -> P2034): cada uno espera
   * la fila sin confirmar del otro, y Postgres tarda ~1 s (deadlock_timeout) en abortar a uno.
   * Por eso cada reserva toma antes un bloqueo de transacciÃ³n (pg_advisory_xact_lock): las reservas
   * simultÃ¡neas se ponen en fila, cada una ve confirmada a la anterior y recibe 23P01 al instante.
   * El bloqueo dura lo que el INSERT (milisegundos; el OCR queda fuera) y se libera solo al terminar.
   * La garantÃ­a sigue siendo la restricciÃ³n EXCLUDE; el reintento ante P2034 queda como respaldo.
   */
  async create(input: NewAppointment): Promise<AppointmentRecord> {
    const overlapError = () => new AppError('APPOINTMENT_OVERLAP', 409, 'Appointment overlaps an existing booking');
    for (let attempt = 1; ; attempt++) {
      try {
        const { items, ...appointment } = input;
        const a = await getPrisma().$transaction(async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('nailstudio:appointments:create'))::text AS locked`;
          return tx.appointment.create({
            data: {
              ...appointment,
              status: 'PENDING_PAYMENT',
              items: { create: items.map((item, sortOrder) => ({ ...item, sortOrder })) },
            },
            include: WITH_ITEMS,
          });
        });
        return toRecord(a);
      } catch (e) {
        if (isOverlapViolation(e)) throw overlapError();
        if (isWriteConflict(e)) {
          if (attempt >= CREATE_MAX_ATTEMPTS) throw overlapError();
          await new Promise((r) => setTimeout(r, 10 + Math.random() * 40)); // pequeÃ±a espera aleatoria
          continue;
        }
        throw e;
      }
    }
  },

  /**
   * Cambio de estado atÃ³mico: solo se aplica si la cita sigue en uno de los estados `from`.
   * Con `logNote`, la nota de bitÃ¡cora se escribe en la misma transacciÃ³n.
   * Devuelve null si la cita no existe o ya cambiÃ³ de estado (el servicio decide 404 o 409).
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
      const a = await tx.appointment.findUniqueOrThrow({ where: { id }, include: WITH_ITEMS });
      return toRecord(a);
    });
  },

  /**
   * RN-05: PENDING_PAYMENT sin comprobante cuyo plazo venciÃ³ -> EXPIRED. Devuelve cuÃ¡ntas expiraron.
   * Plazo: `payment_deadline` guardado al reservar; las citas anteriores (sin plazo) vencen si se crearon antes de `legacyCutoff`.
   */
  async expirePending(now: Date, legacyCutoff: Date): Promise<number> {
    const { count } = await getPrisma().appointment.updateMany({
      where: {
        deletedAt: null,
        status: 'PENDING_PAYMENT',
        voucherUploadedAt: null,
        OR: [{ paymentDeadline: { lt: now } }, { paymentDeadline: null, createdAt: { lt: legacyCutoff } }],
      },
      data: { status: 'EXPIRED' },
    });
    return count;
  },

  /** Citas CONFIRMED que empiezan dentro de [from, to] y aÃºn no tienen el recordatorio indicado. */
  async listReminderCandidates(kind: 'email' | 'whatsapp1h', from: Date, to: Date): Promise<AppointmentRecord[]> {
    const rows = await getPrisma().appointment.findMany({
      where: {
        deletedAt: null,
        status: 'CONFIRMED',
        startAt: { gte: from, lte: to },
        ...(kind === 'email' ? { remindedAt: null } : { reminder1hSentAt: null }),
      },
      orderBy: { startAt: 'asc' },
      include: WITH_ITEMS,
    });
    return rows.map(toRecord);
  },

  /**
   * Reclama el envÃ­o de un recordatorio (idempotencia entre ejecuciones e instancias):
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

  // ───────── Fotos del diseño y nota por servicio (fase 4.5) ─────────

  /**
   * Agrega una foto al servicio, dentro de una transacción que bloquea la fila del servicio (FOR UPDATE):
   * dos subidas simultáneas se ponen en fila y nunca pasan de `max`. Vuelve a comprobar que la cita siga
   * editable (activa y sin empezar), porque la subida al Storage pudo tardar.
   */
  async addDesignPhoto(
    appointmentId: string,
    itemId: string,
    storagePath: string,
    max: number,
    now: Date,
  ): Promise<{ result: 'ok'; photo: AppointmentDesignPhotoRecord } | { result: 'missing' | 'full' | 'closed' }> {
    if (!isUuid(appointmentId) || !isUuid(itemId)) return { result: 'missing' };
    return getPrisma().$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM appointment_items
         WHERE id = ${itemId}::uuid AND appointment_id = ${appointmentId}::uuid
         FOR UPDATE`;
      if (locked.length === 0) return { result: 'missing' as const };
      const appt = await tx.appointment.findFirst({ where: { id: appointmentId, deletedAt: null }, select: { status: true, startAt: true } });
      if (!appt) return { result: 'missing' as const };
      if (!ACTIVE_STATUSES.includes(appt.status) || appt.startAt <= now) return { result: 'closed' as const };
      const existing = await tx.appointmentDesignPhoto.findMany({ where: { appointmentItemId: itemId }, select: { sortOrder: true } });
      if (existing.length >= max) return { result: 'full' as const };
      const sortOrder = existing.reduce((m, p) => Math.max(m, p.sortOrder + 1), 0);
      const photo = await tx.appointmentDesignPhoto.create({
        data: { appointmentId, appointmentItemId: itemId, storagePath, sortOrder },
      });
      return { result: 'ok' as const, photo: photoRecord(photo) };
    });
  },

  /** Borra la foto (solo si es de ese servicio y esa cita). Devuelve la ruta en Storage para borrar el archivo. */
  async deleteDesignPhoto(appointmentId: string, itemId: string, photoId: string): Promise<string | null> {
    if (!isUuid(appointmentId) || !isUuid(itemId) || !isUuid(photoId)) return null;
    return getPrisma().$transaction(async (tx) => {
      const photo = await tx.appointmentDesignPhoto.findFirst({
        where: { id: photoId, appointmentItemId: itemId, appointmentId },
        select: { storagePath: true },
      });
      if (!photo) return null;
      const { count } = await tx.appointmentDesignPhoto.deleteMany({ where: { id: photoId } });
      return count === 1 ? photo.storagePath : null;
    });
  },

  /** Guarda la nota y/o la preferencia del diseño (solo los campos enviados). false si el servicio no es de esa cita. */
  async setDesignNote(
    appointmentId: string,
    itemId: string,
    patch: { note?: string | null; preference?: DesignPreference | null },
  ): Promise<boolean> {
    if (!isUuid(appointmentId) || !isUuid(itemId)) return false;
    const { count } = await getPrisma().appointmentItem.updateMany({
      where: { id: itemId, appointmentId },
      data: {
        ...(patch.note !== undefined ? { designNote: patch.note } : {}),
        ...(patch.preference !== undefined ? { designPreference: patch.preference } : {}),
      },
    });
    return count === 1;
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

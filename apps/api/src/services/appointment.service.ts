import { AppError } from '../utils/errors.js';
import { ACTIVE_STATUSES, appointmentRepo, type AppointmentPatch } from '../repositories/appointment.repo.js';
import { studioConfigRepo } from '../repositories/studioConfig.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import { catalogService } from './catalog.service.js';
import { computeStarts, minutesToHhmm, openingForDate, weekdayOfDate, type StartOption } from '../domain/schedule.js';
import { localDayStartUtc, localTimeToUtc, toStudyDate } from '../utils/time.js';
import { normalizePhoneE164 } from '../utils/phone.js';
import { validateVoucherImage } from '../utils/voucherOcr.js';
import { parseDesignPhoto, parseVoucherImage, type VoucherImage } from '../utils/voucherImage.js';
import { hashAppointmentToken, newAppointmentToken } from '../utils/appointmentToken.js';
import { getDesignStorage, getVoucherStorage } from '../storage/voucherStorage.js';
import { designEnv } from '../config/env.js';
import { notifyAppointmentReview } from './clientNotification.service.js';
import { randomUUID } from 'node:crypto';
import type {
  AppointmentItemRecord,
  AppointmentLogRecord,
  AppointmentRecord,
  AppointmentStatus,
  DesignPreference,
  Role,
  StudioConfigRecord,
  StudioShiftRecord,
  UserRecord,
} from '../types/index.js';
import type { CreateAppointmentInput } from '../validators/appointment.validators.js';

const PENDING_PAYMENT_TTL_MS = 15 * 60 * 1000;

/** Quién pide ver o modificar una cita: sesión (si hay) y/o token de reserva (si lo envió). */
export interface AppointmentViewer {
  user?: { id: string; role: Role } | null;
  token?: string | null;
}

function isStaff(role: Role | undefined): boolean {
  return role === 'ADMIN' || role === 'MANICURIST';
}

/**
 * ¿La cita es de esta usuaria? Por clientId; las citas antiguas sin clientId se asocian por correo
 * o teléfono (respaldo de M4). Es la misma regla de "Mis citas".
 */
function isOwnedBy(appt: AppointmentRecord, user: UserRecord): boolean {
  if (appt.deletedAt) return false;
  if (appt.clientId) return appt.clientId === user.id;
  const userEmail = String(user.email || '').trim().toLowerCase();
  const userPhone = normalizePhoneE164(user.phone);
  const apptEmail = String(appt.clientEmail || '').trim().toLowerCase();
  const apptPhone = normalizePhoneE164(appt.clientPhone);
  const emailMatch = Boolean(userEmail && apptEmail && userEmail === apptEmail);
  const phoneMatch = Boolean(userPhone && apptPhone && userPhone === apptPhone);
  return emailMatch || phoneMatch;
}

/**
 * RN-01: puede ver/modificar la cita el staff, su dueña con sesión, o quien tenga su token de reserva.
 * A cualquier otra persona la cita "no existe" (404), aunque conozca el UUID.
 */
async function canAccess(appt: AppointmentRecord, viewer: AppointmentViewer): Promise<boolean> {
  if (viewer.user && isStaff(viewer.user.role)) return true;
  if (viewer.token && (await appointmentRepo.hasAccessToken(appt.id, hashAppointmentToken(viewer.token)))) return true;
  if (viewer.user) {
    const user = await usersRepo.findById(viewer.user.id);
    if (user && !user.deletedAt && isOwnedBy(appt, user)) return true;
  }
  return false;
}

/** Compensación: si la BD no guardó la referencia, el archivo subido no debe quedar huérfano. */
async function discardUploaded(objectPath: string): Promise<void> {
  try {
    await getVoucherStorage().remove([objectPath]);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[vouchers] no se pudo borrar un comprobante huérfano:', e instanceof Error ? e.message : e);
  }
}

/**
 * Fotos del diseño (fase 4.5): solo la dueña de la cita con sesión, mientras la cita esté activa
 * (PENDING_PAYMENT o CONFIRMED) y no haya empezado. Otra persona -> 404 (como RN-01); cita cerrada -> 409.
 */
async function requireEditableItem(appointmentId: string, itemId: string, userId: string) {
  await expirePendingAppointments();
  const [appt, user] = await Promise.all([appointmentRepo.find(appointmentId), usersRepo.findById(userId)]);
  if (!appt || !user || user.deletedAt || !isOwnedBy(appt, user)) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
  const item = appt.items.find((i) => i.id !== null && i.id === itemId);
  if (!item) throw new AppError('NOT_FOUND', 404, 'Servicio no encontrado en esta cita.');
  if (!ACTIVE_STATUSES.includes(appt.status) || new Date(appt.startAt).getTime() <= Date.now()) throw designLocked();
  return { appt, item };
}

function designLocked(): AppError {
  return new AppError('DESIGN_LOCKED', 409, 'Ya no se pueden cambiar los diseños de esta cita.');
}

async function discardDesign(objectPath: string): Promise<void> {
  try {
    await getDesignStorage().remove([objectPath]);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[designs] no se pudo borrar una foto:', e instanceof Error ? e.message : e);
  }
}

function voucherObjectPath(appointmentId: string, img: VoucherImage): string {
  // Ruta sin datos personales: id de la cita + nombre aleatorio (cada subida es un archivo nuevo)
  return `${appointmentId}/${randomUUID()}.${img.ext}`;
}

/**
 * Dueña de una cita nueva (P5, cierra "clientId sin sesión"):
 *  - Clienta con sesión: la cita es suya. Si manda otro clientId -> 403 (no puede reservar a nombre de otra).
 *  - Staff: puede indicar la clienta; debe existir (422).
 *  - Sin sesión: reserva como invitada. Mandar clientId sin sesión -> 401.
 */
async function resolveClientId(
  requested: string | undefined,
  actor: { id: string; role: Role } | null | undefined,
): Promise<string | null> {
  if (!actor) {
    if (requested) throw new AppError('UNAUTHORIZED', 401, 'Inicia sesión para reservar a nombre de tu cuenta.');
    return null;
  }
  if (actor.role === 'CLIENT') {
    if (requested && requested !== actor.id) {
      throw new AppError('FORBIDDEN', 403, 'No puedes reservar a nombre de otra clienta.');
    }
    const me = await usersRepo.findById(actor.id);
    return me && !me.deletedAt ? me.id : null;
  }
  if (!requested) return null;
  const owner = await usersRepo.findById(requested);
  if (!owner || owner.deletedAt || owner.role !== 'CLIENT') throw new AppError('VALIDATION_ERROR', 422, 'Invalid clientId');
  return owner.id;
}

/**
 * RN-05: PENDING_PAYMENT sin comprobante con el plazo vencido -> EXPIRED (un solo UPDATE condicionado).
 * Plazo = `paymentDeadline` de cada cita (paymentWindowMin al reservar); las citas anteriores, 15 min.
 */
export async function expirePendingAppointments(): Promise<number> {
  const now = Date.now();
  return appointmentRepo.expirePending(new Date(now), new Date(now - PENDING_PAYMENT_TTL_MS));
}

/**
 * Un cambio de estado no se aplicó (la cita no existe o ya no está en el estado esperado).
 * Se vuelve a leer para responder igual que antes: 404 si no existe, 409 si el estado no lo permite.
 */
async function transitionFailed(id: string): Promise<never> {
  const current = await appointmentRepo.find(id);
  if (!current) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
  throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
}

async function requireTransition(
  id: string,
  from: AppointmentStatus[],
  patch: AppointmentPatch,
  logNote?: string,
): Promise<AppointmentRecord> {
  const updated = await appointmentRepo.transition(id, from, patch, logNote);
  return updated ?? transitionFailed(id);
}

function overlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

function getActiveShifts(cfg: StudioConfigRecord): StudioShiftRecord[] {
  const shifts = Array.isArray(cfg.shifts) ? cfg.shifts : [];
  const active = shifts.filter((s) => s && s.active !== false && /^\d{2}:\d{2}$/.test(s.start) && /^\d{2}:\d{2}$/.test(s.end));
  return active.length > 0
    ? active
    : [
        { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
        { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
        { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
        { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
      ];
}

function shiftWindow(date: string, shift: StudioShiftRecord): { start: Date; end: Date } | null {
  const start = localTimeToUtc(date, shift.start);
  const end = localTimeToUtc(date, shift.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
  if (end.getTime() <= start.getTime()) return null;
  return { start, end };
}

export interface AvailabilityBlock {
  start: string; // HH:mm local
  end: string;   // HH:mm local
  label: string;
  startAt: string; // ISO UTC
  endAt: string;   // ISO UTC
  available: boolean;
}

export interface AvailabilityResponse {
  dayBlocked: boolean;
  message?: string;
  /** Turnos fijos (formato anterior, lo usa la web). */
  blocks: AvailabilityBlock[];
  /** Carrito (solo si se pide `durationMaxMin`): horas de inicio libres para esa duración. */
  starts?: StartOption[];
  opening?: { open: string; close: string } | null;
  slotIntervalMin?: number;
  bufferMin?: number;
  durationMinMin?: number;
  durationMaxMin?: number;
}

const SLOT_TAKEN_MESSAGE = 'Ese horario acaba de ocuparse, elige otro.';

function isDateBlocked(cfg: StudioConfigRecord, date: string): boolean {
  const workingDays = Array.isArray(cfg.workingDays) && cfg.workingDays.length > 0 ? cfg.workingDays : [1, 2, 3, 4, 5, 6];
  const weekday = weekdayOfDate(date);
  if (!workingDays.includes(weekday)) return true;
  const blockedDates = Array.isArray(cfg.blockedDates) ? cfg.blockedDates : [];
  if (blockedDates.includes(date)) return true;
  return false;
}

function isSlotBlocked(cfg: StudioConfigRecord, date: string, startTime: string): boolean {
  const blockedSlots = Array.isArray(cfg.blockedSlots) ? cfg.blockedSlots : [];
  return blockedSlots.some((s) => s.date === date && s.startTime === startTime);
}

/** Rango [00:00, 24:00 + limpieza) del día local, para traer en una consulta las citas que pueden chocar. */
function dayRangeUtc(date: string, bufferMin: number): { from: Date; to: Date } {
  const from = localDayStartUtc(date);
  return { from, to: new Date(from.getTime() + (24 * 60 + bufferMin) * 60_000) };
}

/** Columnas "de un servicio" de la cita, derivadas del carrito (la agenda, la web y los reportes las siguen leyendo). */
function legacyColumns(items: AppointmentItemRecord[]) {
  return {
    serviceId: items[0].serviceId,
    serviceName: items.map((i) => i.serviceName).join(' + '),
    // La columna es obligatoria: largo del primer servicio de manos; si solo hay pies, 'S' (no se muestra: manda items[])
    length: (items.find((i) => i.area === 'HANDS' && i.length)?.length ?? 'S') as AppointmentRecord['length'],
    effectIds: [...new Set(items.flatMap((i) => i.effectIds))],
    includeRemoval: items.some((i) => i.includeRemoval),
  };
}

export const appointmentService = {
  async availability(
    date: string,
    durations?: { durationMinMin?: number; durationMaxMin?: number },
  ): Promise<AvailabilityResponse> {
    const legacy = await this.legacyAvailability(date);
    const max = durations?.durationMaxMin;
    if (!max) return legacy;

    const min = Math.min(durations?.durationMinMin ?? max, max);
    const cfg = await studioConfigRepo.get();
    const opening = openingForDate(cfg, date);
    const { from, to } = dayRangeUtc(date, cfg.bufferMin);
    const busy = opening ? await appointmentRepo.listActiveOverlapping(from, to) : [];
    const starts = computeStarts({ cfg, date, durationMinMin: min, durationMaxMin: max, busy, now: new Date() });
    return {
      ...legacy,
      dayBlocked: !opening,
      ...(opening ? {} : { message: 'No hay atención disponible en esta fecha' }),
      starts,
      opening: opening ? { open: minutesToHhmm(opening.open), close: minutesToHhmm(opening.close) } : null,
      slotIntervalMin: cfg.slotIntervalMin,
      bufferMin: cfg.bufferMin,
      durationMinMin: min,
      durationMaxMin: max,
    };
  },

  /** Turnos fijos de 3 h (formato M2, sin cambios: lo usa la web). */
  async legacyAvailability(date: string): Promise<AvailabilityResponse> {
    await expirePendingAppointments();
    const cfg = await studioConfigRepo.get();
    const shifts = getActiveShifts(cfg);

    if (isDateBlocked(cfg, date)) {
      const blocks: AvailabilityBlock[] = shifts.map((shift) => {
        const win = shiftWindow(date, shift);
        const label = shift.label?.trim() || `${shift.start} - ${shift.end}`;
        return {
          start: shift.start,
          end: shift.end,
          label,
          startAt: win ? win.start.toISOString() : '',
          endAt: win ? win.end.toISOString() : '',
          available: false,
        };
      });
      return {
        dayBlocked: true,
        message: 'No hay atención disponible en esta fecha',
        blocks,
      };
    }

    // Una sola consulta: citas activas que tocan el rango cubierto por los turnos del día
    const windows = shifts
      .map((shift) => shiftWindow(date, shift))
      .filter((w): w is { start: Date; end: Date } => Boolean(w));
    const activeAppointments = windows.length
      ? await appointmentRepo.listActiveOverlapping(
          new Date(Math.min(...windows.map((w) => w.start.getTime()))),
          new Date(Math.max(...windows.map((w) => w.end.getTime()))),
        )
      : [];

    const blocks = shifts.map((shift) => {
      const win = shiftWindow(date, shift);
      const label = shift.label?.trim() || `${shift.start} - ${shift.end}`;
      if (!win) {
        return {
          start: shift.start,
          end: shift.end,
          label,
          startAt: '',
          endAt: '',
          available: false,
        };
      }
      const conflicts = activeAppointments.some((a) =>
        overlap(win.start, win.end, new Date(a.startAt), new Date(a.endAt)),
      );
      const slotBlocked = isSlotBlocked(cfg, date, shift.start);
      return {
        start: shift.start,
        end: shift.end,
        label,
        startAt: win.start.toISOString(),
        endAt: win.end.toISOString(),
        available: !conflicts && !slotBlocked,
      };
    });

    return { dayBlocked: false, blocks };
  },

  async create(
    input: CreateAppointmentInput,
    actor?: { id: string; role: Role } | null,
  ): Promise<{ appointment: AppointmentRecord; accessToken: string }> {
    await expirePendingAppointments();

    const cfg = await studioConfigRepo.get();
    const isCart = 'items' in input;

    // Precio y duración se calculan SIEMPRE en el servidor (RN-02/03); el formato viejo es un carrito de 1
    const quote = await catalogService.quoteCart(
      isCart
        ? input.items
        : [{ serviceId: input.serviceId, length: input.length, effectIds: input.effectIds ?? [], includeRemoval: input.includeRemoval ?? false }],
    );
    const items: AppointmentItemRecord[] = quote.items.map(({ breakdown: _breakdown, ...item }) => item);

    const start = new Date(input.startAt);
    if (isNaN(start.getTime())) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid startAt');
    }
    const dateStr = toStudyDate(start);

    let end: Date;
    if (isCart) {
      // Carrito: la hora debe ser una de las que ofrece la agenda (sin mirar otras citas: eso se decide abajo, con 409)
      if (!openingForDate(cfg, dateStr)) {
        throw new AppError('VALIDATION_ERROR', 422, 'No hay atención disponible en esta fecha. Por favor selecciona otra fecha.');
      }
      const option = computeStarts({
        cfg,
        date: dateStr,
        durationMinMin: quote.durationMinMin,
        durationMaxMin: quote.durationMaxMin,
        busy: [],
        now: new Date(),
      }).find((o) => o.startAt === start.toISOString());
      if (!option) {
        throw new AppError('VALIDATION_ERROR', 422, 'La hora elegida no está disponible para esta duración. Por favor elige otra hora.');
      }
      end = new Date(option.reservedUntil); // inicio + duración máxima + limpieza
    } else {
      // Formato anterior: turnos fijos, la cita reserva el turno completo (sin cambios, lo usa la web)
      const shifts = getActiveShifts(cfg);
      if (isDateBlocked(cfg, dateStr)) {
        throw new AppError('VALIDATION_ERROR', 422, 'No hay atención disponible en esta fecha. Por favor selecciona otra fecha.');
      }
      const matchedShift = shifts
        .map((shift) => ({ shift, win: shiftWindow(dateStr, shift) }))
        .find(({ win }) => win && win.start.getTime() === start.getTime());
      if (!matchedShift || !matchedShift.win) {
        throw new AppError('VALIDATION_ERROR', 422, 'El horario seleccionado no corresponde a un turno disponible.');
      }
      if (isSlotBlocked(cfg, dateStr, matchedShift.shift.start)) {
        throw new AppError('VALIDATION_ERROR', 422, 'El turno seleccionado no está disponible. Por favor elige otro horario.');
      }
      end = matchedShift.win.end;
    }

    const overlapError = () =>
      new AppError('APPOINTMENT_OVERLAP', 409, isCart ? SLOT_TAKEN_MESSAGE : 'Appointment overlaps an existing booking');

    // Chequeo temprano: evita correr el OCR si el horario ya está ocupado. NO es la garantía de RN-04:
    // entre este chequeo y el INSERT otra reserva puede ganar; ahí decide la restricción EXCLUDE de la BD
    // (dentro de la transacción con pg_advisory_xact_lock del repositorio).
    if ((await appointmentRepo.listActiveOverlapping(start, end)).length > 0) {
      throw overlapError();
    }

    const clientId = await resolveClientId(input.clientId, actor);

    // Comprobante: primero tipo/tamaño (barato), luego OCR. Todo fuera de cualquier transacción.
    const voucherInput = (input.voucherData ?? input.voucherUrl ?? '').trim();
    const voucher = voucherInput ? parseVoucherImage(voucherInput) : null;
    if (voucher) {
      const ocr = await validateVoucherImage(voucher.bytes, cfg);
      if (!ocr.ok) {
        throw new AppError('VALIDATION_ERROR', 400, ocr.message);
      }
    }

    // El archivo se sube ANTES del INSERT (la fila solo apunta a archivos que existen).
    // Si el INSERT falla (p. ej. RN-04: otra reserva ganó el turno durante el OCR), se borra el archivo.
    const id = randomUUID();
    const objectPath = voucher ? voucherObjectPath(id, voucher) : null;
    if (voucher && objectPath) await getVoucherStorage().upload(objectPath, voucher.bytes, voucher.contentType);

    const { token, hash } = newAppointmentToken();
    try {
      const appointment = await appointmentRepo.create({
        id,
        accessTokenHash: hash,
        clientId,
        clientName: input.clientName,
        clientPhone: normalizePhoneE164(input.clientPhone) || input.clientPhone,
        clientEmail: String(input.clientEmail || '').trim().toLowerCase(),
        ...legacyColumns(items),
        items,
        startAt: start,
        endAt: end,
        durationMin: quote.durationMaxMin,
        durationMinMin: quote.durationMinMin,
        durationMaxMin: quote.durationMaxMin,
        paymentDeadline: new Date(Date.now() + cfg.paymentWindowMin * 60_000),
        priceTotal: quote.priceTotal,
        depositAmount: cfg.depositAmount, // copiado al reservar: base del resumen de ingresos (P6)
        voucherPath: objectPath,
        voucherUploadedAt: voucher ? new Date() : null,
      });
      // El token en claro solo existe en esta respuesta; la BD guarda su hash.
      return { appointment, accessToken: token };
    } catch (e) {
      if (objectPath) await discardUploaded(objectPath);
      // Otra clienta ganó el horario entre el chequeo y el INSERT (EXCLUDE): mensaje según el formato
      if (e instanceof AppError && e.code === 'APPOINTMENT_OVERLAP') throw overlapError();
      throw e;
    }
  },

  /** RN-01: sin derecho a la cita -> 404 (igual que si no existiera). */
  async get(id: string, viewer: AppointmentViewer): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await appointmentRepo.find(id);
    if (!appt || !(await canAccess(appt, viewer))) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    return appt;
  },

  async uploadVoucher(
    id: string,
    body: { voucherUrl?: string; voucherData?: string },
    viewer: AppointmentViewer,
  ): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await appointmentRepo.find(id);
    // Se comprueba el acceso ANTES de validar, correr OCR o subir nada
    if (!appt || !(await canAccess(appt, viewer))) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    if (appt.status === 'EXPIRED') {
      throw new AppError('APPOINTMENT_EXPIRED', 409, 'Appointment expired');
    }
    if (appt.status === 'COMPLETED' || appt.status === 'CANCELLED') {
      throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
    }
    const input = (body.voucherUrl ?? body.voucherData ?? '').trim();
    if (!input) throw new AppError('VALIDATION_ERROR', 422, 'voucherUrl or voucherData required');
    const voucher = parseVoucherImage(input);

    const ocr = await validateVoucherImage(voucher.bytes, await studioConfigRepo.get());
    if (!ocr.ok) {
      throw new AppError('VALIDATION_ERROR', 400, ocr.message);
    }

    const objectPath = voucherObjectPath(id, voucher);
    await getVoucherStorage().upload(objectPath, voucher.bytes, voucher.contentType);

    // El OCR tarda: la cita pudo expirar o cancelarse mientras tanto. Solo se guarda si sigue activa;
    // si no, se borra el archivo recién subido (compensación).
    let updated: AppointmentRecord | null;
    try {
      updated = await appointmentRepo.transition(id, ACTIVE_STATUSES, {
        voucherPath: objectPath,
        voucherUploadedAt: new Date().toISOString(),
      });
    } catch (e) {
      await discardUploaded(objectPath);
      throw e;
    }
    if (updated) {
      // El comprobante anterior ya no lo referencia nadie
      if (appt.voucherPath && appt.voucherPath !== objectPath) await discardUploaded(appt.voucherPath);
      return updated;
    }
    await discardUploaded(objectPath);
    const current = await appointmentRepo.find(id);
    if (!current) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    if (current.status === 'EXPIRED') throw new AppError('APPOINTMENT_EXPIRED', 409, 'Appointment expired');
    throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
  },

  /** Fase 4.5: sube una foto del diseño a un servicio de la cita (máx. designEnv.maxPerItem). */
  async addDesignPhoto(appointmentId: string, itemId: string, bytes: Buffer, userId: string): Promise<AppointmentRecord> {
    const { item } = await requireEditableItem(appointmentId, itemId, userId);
    const tooMany = () => new AppError('VALIDATION_ERROR', 422, `Máximo ${designEnv.maxPerItem} fotos por servicio.`);
    if (item.designPhotos.length >= designEnv.maxPerItem) throw tooMany(); // aviso temprano; el tope real lo pone el repo
    const photo = parseDesignPhoto(bytes, designEnv.maxBytes);

    // Ruta sin datos personales: <idCita>/<idServicio>/<aleatorio>.<ext> dentro del bucket privado "designs"
    const objectPath = `${appointmentId}/${itemId}/${randomUUID()}.${photo.ext}`;
    await getDesignStorage().upload(objectPath, photo.bytes, photo.contentType);

    let saved: Awaited<ReturnType<typeof appointmentRepo.addDesignPhoto>>;
    try {
      saved = await appointmentRepo.addDesignPhoto(appointmentId, itemId, objectPath, designEnv.maxPerItem, new Date());
    } catch (e) {
      await discardDesign(objectPath);
      throw e;
    }
    if (saved.result !== 'ok') {
      await discardDesign(objectPath); // compensación: la BD no lo guardó
      if (saved.result === 'full') throw tooMany();
      if (saved.result === 'closed') throw designLocked();
      throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    }
    return (await appointmentRepo.find(appointmentId)) as AppointmentRecord;
  },

  /** Fase 4.5: quita una foto del diseño; el archivo se borra del Storage. */
  async deleteDesignPhoto(appointmentId: string, itemId: string, photoId: string, userId: string): Promise<AppointmentRecord> {
    await requireEditableItem(appointmentId, itemId, userId);
    const path = await appointmentRepo.deleteDesignPhoto(appointmentId, itemId, photoId);
    if (!path) throw new AppError('NOT_FOUND', 404, 'Foto no encontrada.');
    await discardDesign(path);
    return (await appointmentRepo.find(appointmentId)) as AppointmentRecord;
  },

  /** Fase 4.5/4.6: nota (vacía = sin nota) y/o preferencia del diseño de un servicio. Lo que no viene no cambia. */
  async setDesignNote(
    appointmentId: string,
    itemId: string,
    body: { designNote?: string | null; designPreference?: DesignPreference | null },
    userId: string,
  ): Promise<AppointmentRecord> {
    await requireEditableItem(appointmentId, itemId, userId);
    const note = body.designNote === undefined ? undefined : body.designNote && body.designNote.trim() ? body.designNote.trim() : null;
    if (!(await appointmentRepo.setDesignNote(appointmentId, itemId, { note, preference: body.designPreference }))) {
      throw new AppError('NOT_FOUND', 404, 'Servicio no encontrado en esta cita.');
    }
    return (await appointmentRepo.find(appointmentId)) as AppointmentRecord;
  },

  async adminList(filter?: { status?: AppointmentStatus; from?: string; to?: string }): Promise<AppointmentRecord[]> {
    await expirePendingAppointments();
    return appointmentRepo.list(filter);
  },

  async listForStaff(filter?: { status?: AppointmentStatus; date?: string }): Promise<AppointmentRecord[]> {
    await expirePendingAppointments();
    const items = await appointmentRepo.list({ status: filter?.status });
    if (filter?.date && /^\d{4}-\d{2}-\d{2}$/.test(filter.date)) {
      return items
        .filter((a) => toStudyDate(new Date(a.startAt)) === filter.date)
        .sort((a, b) => a.startAt.localeCompare(b.startAt));
    }
    return items.sort((a, b) => a.startAt.localeCompare(b.startAt));
  },

  async approve(id: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await requireTransition(id, ['PENDING_PAYMENT'], { status: 'CONFIRMED' });
    // Fase 4.7: aviso en la app + push. Nunca lanza: la aprobación ya quedó hecha.
    await notifyAppointmentReview(appt, 'CONFIRMED');
    return appt;
  },

  async reject(id: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await requireTransition(id, ['PENDING_PAYMENT'], { status: 'CANCELLED' });
    await notifyAppointmentReview(appt, 'REJECTED');
    return appt;
  },

  async complete(
    id: string,
    payload?: { workNotes?: string; attendedShift?: string; attendedAt?: string },
    actor?: { userId: string; role: 'ADMIN' | 'MANICURIST' },
  ): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const workNotes = payload?.workNotes?.trim() || null;
    const attendedShift = payload?.attendedShift?.trim() || null;
    const attendedAt = payload?.attendedAt?.trim() || new Date().toISOString();
    // attended_at es timestamptz: una fecha inválida daría 500
    if (isNaN(new Date(attendedAt).getTime())) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid attendedAt');
    }
    return requireTransition(id, ['CONFIRMED'], {
      status: 'COMPLETED',
      workNotes,
      attendedShift,
      attendedAt,
      completedByUserId: actor?.userId ?? null,
      completedByRole: actor?.role ?? null,
    });
  },

  async cancel(id: string, reason?: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    return requireTransition(id, ACTIVE_STATUSES, { status: 'CANCELLED' }, reason ? `Cancelled: ${reason}` : undefined);
  },

  async listForClient(userId: string): Promise<AppointmentRecord[]> {
    await expirePendingAppointments();
    const user = await usersRepo.findById(userId);
    if (!user || user.deletedAt) throw new AppError('NOT_FOUND', 404, 'User not found');

    // Misma regla de propiedad que GET /appointments/:id (isOwnedBy)
    return (await appointmentRepo.listOwnedOrUnassigned(userId))
      .filter((appt) => isOwnedBy(appt, user))
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  },

  async cancelForClient(userId: string, id: string, reason?: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await appointmentRepo.find(id);
    if (!appt) throw new AppError('NOT_FOUND', 404, 'Appointment not found');

    const mine = (await this.listForClient(userId)).some((a) => a.id === id);
    if (!mine) throw new AppError('NOT_FOUND', 404, 'Appointment not found');

    if (appt.status !== 'PENDING_PAYMENT' && appt.status !== 'CONFIRMED') {
      throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
    }

    const now = Date.now();
    const start = new Date(appt.startAt).getTime();
    if (!Number.isFinite(start) || now >= start) {
      throw new AppError('CANCEL_NOT_ALLOWED', 409, 'Solo puedes cancelar citas próximas antes de la hora de inicio.');
    }

    return requireTransition(
      id,
      ACTIVE_STATUSES,
      { status: 'CANCELLED' },
      reason ? `Cancelled by client: ${reason}` : undefined,
    );
  },

  async addLog(id: string, note: string): Promise<AppointmentLogRecord> {
    const appt = await appointmentRepo.find(id);
    if (!appt) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    return appointmentRepo.addLog(id, note);
  },

  async logs(id: string): Promise<AppointmentLogRecord[]> {
    const appt = await appointmentRepo.find(id);
    if (!appt) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    return appointmentRepo.logs(id);
  },
};

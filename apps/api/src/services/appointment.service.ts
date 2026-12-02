import { AppError } from '../utils/errors.js';
import { ACTIVE_STATUSES, appointmentRepo, type AppointmentPatch } from '../repositories/appointment.repo.js';
import { catalogRepo } from '../repositories/catalog.repo.js';
import { studioConfigRepo } from '../repositories/studioConfig.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import { catalogService } from './catalog.service.js';
import { localTimeToUtc, toStudyDate } from '../utils/time.js';
import { normalizePhoneE164 } from '../utils/phone.js';
import { validateVoucherImage } from '../utils/voucherOcr.js';
import type {
  AppointmentLogRecord,
  AppointmentRecord,
  AppointmentStatus,
  StudioConfigRecord,
  StudioShiftRecord,
} from '../types/index.js';
import type { CreateAppointmentInput } from '../validators/appointment.validators.js';

const PENDING_PAYMENT_TTL_MS = 15 * 60 * 1000;

/** RN-05: PENDING_PAYMENT sin comprobante por más de 15 min -> EXPIRED (un solo UPDATE condicionado). */
export async function expirePendingAppointments(): Promise<number> {
  return appointmentRepo.expirePending(new Date(Date.now() - PENDING_PAYMENT_TTL_MS));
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
  blocks: AvailabilityBlock[];
}

function weekdayOfDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0..6
}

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

export const appointmentService = {
  async availability(date: string, _durationMin?: number): Promise<AvailabilityResponse> {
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

  async create(input: CreateAppointmentInput): Promise<AppointmentRecord> {
    await expirePendingAppointments();

    const cfg = await studioConfigRepo.get();
    const service = await catalogRepo.findService(input.serviceId);
    if (!service || !service.active) {
      throw new AppError('NOT_FOUND', 404, 'Service not found');
    }

    const quote = await catalogService.quote({
      serviceId: input.serviceId,
      length: input.length,
      effectIds: input.effectIds ?? [],
      includeRemoval: input.includeRemoval ?? false,
    });

    const start = new Date(input.startAt);
    if (isNaN(start.getTime())) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid startAt');
    }

    // Turnos fijos: la cita debe coincidir con un bloque configurado para ese día y reservar el bloque completo
    const dateStr = toStudyDate(start);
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
    const end = matchedShift.win.end;

    // Chequeo temprano: evita correr el OCR si el turno ya está ocupado. NO es la garantía de RN-04:
    // entre este chequeo y el INSERT otra reserva puede ganar; ahí decide la restricción EXCLUDE de la BD.
    if ((await appointmentRepo.listActiveOverlapping(start, end)).length > 0) {
      throw new AppError('APPOINTMENT_OVERLAP', 409, 'Appointment overlaps an existing booking');
    }

    // clientId es una columna uuid con FK a users: un id inexistente daría 500, así que se rechaza con 422.
    // (Que se acepte sin sesión sigue pendiente para P5.)
    let clientId: string | null = null;
    if (input.clientId) {
      const owner = await usersRepo.findById(input.clientId);
      if (!owner || owner.deletedAt) throw new AppError('VALIDATION_ERROR', 422, 'Invalid clientId');
      clientId = owner.id;
    }

    // OCR fuera de cualquier transacción: tarda segundos y no debe retener bloqueos.
    const voucherInput = (input.voucherData ?? input.voucherUrl ?? '').trim();
    let voucherUrl: string | null = null;
    let voucherUploadedAt: Date | null = null;
    if (voucherInput) {
      const ocr = await validateVoucherImage(voucherInput, cfg);
      if (!ocr.ok) {
        throw new AppError('VALIDATION_ERROR', 400, ocr.message);
      }
      voucherUrl = voucherInput;
      voucherUploadedAt = new Date();
    }

    // RN-04: si otra reserva ocupó el turno mientras corría el OCR, la BD responde 23P01 -> 409.
    return appointmentRepo.create({
      clientId,
      clientName: input.clientName,
      clientPhone: normalizePhoneE164(input.clientPhone) || input.clientPhone,
      clientEmail: String(input.clientEmail || '').trim().toLowerCase(),
      serviceId: input.serviceId,
      serviceName: service.name,
      length: input.length,
      effectIds: input.effectIds ?? [],
      includeRemoval: input.includeRemoval ?? false,
      startAt: start,
      endAt: end,
      durationMin: quote.durationMin,
      priceTotal: quote.priceTotal,
      depositAmount: cfg.depositAmount, // copiado al reservar: base del resumen de ingresos (P6)
      voucherUrl,
      voucherUploadedAt,
    });
  },

  async get(id: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await appointmentRepo.find(id);
    if (!appt) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    return appt;
  },

  async uploadVoucher(id: string, body: { voucherUrl?: string; voucherData?: string }): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    const appt = await appointmentRepo.find(id);
    if (!appt) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    if (appt.status === 'EXPIRED') {
      throw new AppError('APPOINTMENT_EXPIRED', 409, 'Appointment expired');
    }
    if (appt.status === 'COMPLETED' || appt.status === 'CANCELLED') {
      throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
    }
    const url = (body.voucherUrl ?? body.voucherData ?? '').trim();
    if (!url) throw new AppError('VALIDATION_ERROR', 422, 'voucherUrl or voucherData required');

    const ocr = await validateVoucherImage(url, await studioConfigRepo.get());
    if (!ocr.ok) {
      throw new AppError('VALIDATION_ERROR', 400, ocr.message);
    }

    // El OCR tarda: la cita pudo expirar o cancelarse mientras tanto. Solo se guarda si sigue activa.
    const updated = await appointmentRepo.transition(id, ACTIVE_STATUSES, {
      voucherUrl: url,
      voucherUploadedAt: new Date().toISOString(),
    });
    if (updated) return updated;
    const current = await appointmentRepo.find(id);
    if (!current) throw new AppError('NOT_FOUND', 404, 'Appointment not found');
    if (current.status === 'EXPIRED') throw new AppError('APPOINTMENT_EXPIRED', 409, 'Appointment expired');
    throw new AppError('INVALID_STATUS_TRANSITION', 409, 'Invalid status transition');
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
    return requireTransition(id, ['PENDING_PAYMENT'], { status: 'CONFIRMED' });
  },

  async reject(id: string): Promise<AppointmentRecord> {
    await expirePendingAppointments();
    return requireTransition(id, ['PENDING_PAYMENT'], { status: 'CANCELLED' });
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

    const userEmail = String(user.email || '').trim().toLowerCase();
    const userPhone = normalizePhoneE164(user.phone);

    const matchesClientOwner = (appt: AppointmentRecord): boolean => {
      if (appt.deletedAt) return false;
      if (appt.clientId) return appt.clientId === userId;

      // Respaldo seguro solo si clientId no está asignado a otro usuario distinto
      const apptEmail = String(appt.clientEmail || '').trim().toLowerCase();
      const apptPhone = normalizePhoneE164(appt.clientPhone);
      const emailMatch = Boolean(userEmail && apptEmail && userEmail === apptEmail);
      const phoneMatch = Boolean(userPhone && apptPhone && userPhone === apptPhone);
      return emailMatch || phoneMatch;
    };

    return (await appointmentRepo.listOwnedOrUnassigned(userId))
      .filter(matchesClientOwner)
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

import { DateTime } from 'luxon';
import { env } from '@/config/env';
import type { AppointmentRecord, AppointmentStatus, StudioConfigRecord } from '@/features/booking/types';

/** Estados que se ven en el calendario, en el orden de las secciones del día. */
export const CALENDAR_STATUSES = ['PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED'] as const satisfies readonly AppointmentStatus[];
export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];

export type DayMarks = Partial<Record<CalendarStatus, true>>;

/** Fecha (YYYY-MM-DD) de la cita en la zona del estudio (America/Guayaquil), nunca la fecha UTC. */
export function studioDateOf(iso: string): string | null {
  const d = DateTime.fromISO(iso, { zone: 'utc' }).setZone(env.studioTimeZone);
  return d.isValid ? d.toISODate() : null;
}

export function isCalendarStatus(status: AppointmentStatus): status is CalendarStatus {
  return (CALENDAR_STATUSES as readonly AppointmentStatus[]).includes(status);
}

/** Un puntito por ESTADO presente en el día (máximo 3), no uno por cita. */
export function buildDayMarks(appointments: AppointmentRecord[]): Map<string, DayMarks> {
  const marks = new Map<string, DayMarks>();
  for (const a of appointments) {
    if (!isCalendarStatus(a.status)) continue;
    const day = studioDateOf(a.startAt);
    if (!day) continue;
    const m = marks.get(day) ?? {};
    m[a.status] = true;
    marks.set(day, m);
  }
  return marks;
}

/**
 * Día apagado: bloqueado completo (blockedDates) o no laborable según el horario.
 * Un turno bloqueado suelto (blockedSlots) NO apaga el día. Mismo criterio que la API: si hay
 * `openingHours`, laborable = tiene horario ese día de la semana; si no, `workingDays` (por defecto Lun–Sáb).
 */
export function isDayOff(dayIso: string, cfg: StudioConfigRecord | undefined): boolean {
  if (!cfg) return false;
  if ((cfg.blockedDates ?? []).includes(dayIso)) return true;
  const weekday = DateTime.fromISO(dayIso, { zone: env.studioTimeZone }).weekday % 7; // 0 = domingo
  if (cfg.openingHours && cfg.openingHours.length > 0) return !cfg.openingHours.some((h) => h.day === weekday);
  const working = cfg.workingDays && cfg.workingDays.length > 0 ? cfg.workingDays : [1, 2, 3, 4, 5, 6];
  return !working.includes(weekday);
}

/** Semanas del mes (lunes a domingo); null = casilla vacía antes del 1 o después del último día. */
export function monthGrid(monthIso: string): (string | null)[][] {
  const first = DateTime.fromISO(monthIso, { zone: env.studioTimeZone }).startOf('month');
  const cells: (string | null)[] = Array.from({ length: first.weekday - 1 }, () => null);
  for (let d = 0; d < first.daysInMonth!; d++) cells.push(first.plus({ days: d }).toISODate());
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Al cambiar de mes: hoy si es el mes actual; si no, el día 1. */
export function dayForMonth(monthIso: string, todayIso: string): string {
  const month = DateTime.fromISO(monthIso, { zone: env.studioTimeZone }).startOf('month');
  const today = DateTime.fromISO(todayIso, { zone: env.studioTimeZone });
  return month.hasSame(today, 'month') ? todayIso : month.toISODate()!;
}

import { DateTime } from 'luxon';
import type { AppointmentRecord, AppointmentStatus, OpeningHoursRecord } from '@/features/booking/types';
import { toStudio } from '@/features/cart/ui';
import { env } from '@/config/env';

/** Estados que ocupan la agenda en la línea de tiempo (canceladas y expiradas no se dibujan). */
export const TIMELINE_STATUSES: AppointmentStatus[] = ['PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED'];

export interface TimelineBlock {
  kind: 'appointment';
  appt: AppointmentRecord;
  start: DateTime;
  endEarliest: DateTime;
  endLatest: DateTime;
  /** Fin de la reserva: duración máxima + limpieza (endAt de la API). */
  reservedUntil: DateTime;
  /** Minutos desde el inicio de la línea de tiempo. */
  offsetMin: number;
  serviceMin: number;
  bufferMin: number;
}

export interface TimelineGap {
  kind: 'gap';
  start: DateTime;
  end: DateTime;
  offsetMin: number;
  lengthMin: number;
}

export interface TimelineLayout {
  dayStart: DateTime;
  dayEnd: DateTime;
  totalMin: number;
  /** false si el día no tiene horario de atención (se dibuja igual si hay citas). */
  isOpen: boolean;
  blocks: TimelineBlock[];
  gaps: TimelineGap[];
  hours: DateTime[];
}

const at = (day: DateTime, hhmm: string) =>
  day.set({ hour: Number(hhmm.slice(0, 2)), minute: Number(hhmm.slice(3, 5)), second: 0, millisecond: 0 });

/** Duraciones de la cita: rango del carrito o, en citas viejas, la duración fija. */
export function apptDurations(appt: AppointmentRecord): { min: number; max: number } {
  const max = appt.durationMaxMin ?? appt.durationMin;
  const min = appt.durationMinMin ?? max;
  return { min, max };
}

/** Servicios de la cita: "Soft Gel + Pedicure" (o el servicio único de citas viejas). */
export function apptServices(appt: AppointmentRecord): string {
  const names = (appt.items ?? []).map((i) => i.serviceName).filter(Boolean);
  return names.length > 0 ? names.join(' + ') : appt.serviceName;
}

/**
 * Arma la línea de tiempo de un día (zona del estudio): de la apertura al cierre, con un bloque por cita
 * proporcional a su duración (más la franja de limpieza) y los huecos libres entre ellas.
 * Si alguna cita queda fuera del horario, la línea se extiende para mostrarla.
 */
export function buildTimeline(
  dayIso: string,
  appointments: AppointmentRecord[],
  openingHours: OpeningHoursRecord[],
  minGapMin = 15,
): TimelineLayout {
  const day = DateTime.fromISO(dayIso, { zone: env.studioTimeZone }).setLocale('es').startOf('day');
  const hours = openingHours.find((h) => h.day === day.weekday % 7);
  let dayStart = at(day, hours?.open ?? '08:00');
  let dayEnd = at(day, hours?.close ?? '20:00');

  const blocks: TimelineBlock[] = appointments
    .filter((a) => TIMELINE_STATUSES.includes(a.status) && toStudio(a.startAt).hasSame(day, 'day'))
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
    .map((appt) => {
      const { min, max } = apptDurations(appt);
      const start = toStudio(appt.startAt);
      const endLatest = start.plus({ minutes: max });
      const endAt = toStudio(appt.endAt);
      const reservedUntil = endAt > endLatest ? endAt : endLatest;
      return {
        kind: 'appointment' as const,
        appt,
        start,
        endEarliest: start.plus({ minutes: min }),
        endLatest,
        reservedUntil,
        offsetMin: 0,
        serviceMin: max,
        bufferMin: Math.round(reservedUntil.diff(endLatest, 'minutes').minutes),
      };
    });

  for (const b of blocks) {
    if (b.start < dayStart) dayStart = b.start.startOf('hour');
    if (b.reservedUntil > dayEnd) dayEnd = b.reservedUntil.plus({ minutes: 59 }).startOf('hour');
  }
  for (const b of blocks) b.offsetMin = Math.round(b.start.diff(dayStart, 'minutes').minutes);

  const gaps: TimelineGap[] = [];
  let cursor = dayStart;
  const pushGap = (end: DateTime) => {
    const lengthMin = Math.round(end.diff(cursor, 'minutes').minutes);
    if (lengthMin >= minGapMin) {
      gaps.push({ kind: 'gap', start: cursor, end, offsetMin: Math.round(cursor.diff(dayStart, 'minutes').minutes), lengthMin });
    }
  };
  for (const b of blocks) {
    if (b.start > cursor) pushGap(b.start);
    if (b.reservedUntil > cursor) cursor = b.reservedUntil;
  }
  if (dayEnd > cursor) pushGap(dayEnd);

  const hourMarks: DateTime[] = [];
  for (let h = dayStart.startOf('hour'); h <= dayEnd; h = h.plus({ hours: 1 })) {
    if (h >= dayStart) hourMarks.push(h);
  }

  return {
    dayStart,
    dayEnd,
    totalMin: Math.round(dayEnd.diff(dayStart, 'minutes').minutes),
    isOpen: Boolean(hours),
    blocks,
    gaps: hours ? gaps : [],
    hours: hourMarks,
  };
}

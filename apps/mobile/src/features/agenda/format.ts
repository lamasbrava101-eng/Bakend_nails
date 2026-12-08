import { DateTime } from 'luxon';
import { env } from '@/config/env';
import { colors } from '@/theme/theme';
import type { AppointmentRecord } from '@/features/booking/types';
import { apptDurations } from './timeline';

/** Textos de estado en la agenda del staff (COMPLETED se muestra como "Atendida"). */
export function statusLabel(status: AppointmentRecord['status']): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Pendiente de pago';
    case 'CONFIRMED':
      return 'Confirmada';
    case 'COMPLETED':
      return 'Atendida';
    case 'CANCELLED':
      return 'Cancelada';
    case 'EXPIRED':
      return 'Expirada';
    default:
      return status;
  }
}

export function statusColors(status: AppointmentRecord['status']) {
  switch (status) {
    case 'CONFIRMED':
      return { bg: '#EAF6EE', border: '#9FD3AE', text: '#1F6B3A' };
    case 'PENDING_PAYMENT':
      return { bg: '#FFF7ED', border: '#E6B17E', text: '#8A4B12' };
    case 'COMPLETED':
      return { bg: '#EEF3FF', border: '#B8C7F0', text: '#2F4DA3' };
    case 'CANCELLED':
    case 'EXPIRED':
      return { bg: '#F6ECEB', border: '#D8B7B2', text: '#8A3A32' };
    default:
      return { bg: colors.nude, border: colors.borderGold, text: colors.cacao };
  }
}

function toStudio(iso: string): DateTime {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(env.studioTimeZone);
}

export function formatShift(appt: AppointmentRecord): string {
  const start = toStudio(appt.startAt);
  const end = toStudio(appt.endAt);
  if (!start.isValid || !end.isValid) return '-';
  if (appt.durationMaxMin == null) return `${start.toFormat('HH:mm')} - ${end.toFormat('HH:mm')}`;
  const { min, max } = apptDurations(appt);
  const a = start.plus({ minutes: min }).toFormat('HH:mm');
  const b = start.plus({ minutes: max }).toFormat('HH:mm');
  return `${start.toFormat('HH:mm')} - ${a === b ? a : `${a}–${b}`}`;
}

export function todayIso(): string {
  return DateTime.now().setZone(env.studioTimeZone).toISODate()!;
}

export function formatDateLine(appt: AppointmentRecord): string {
  const start = toStudio(appt.startAt).setLocale('es');
  if (!start.isValid) return appt.startAt;
  return start.toFormat("cccc d 'de' LLLL yyyy");
}

export function isUpcoming(appt: AppointmentRecord): boolean {
  const start = toStudio(appt.startAt);
  const now = DateTime.now().setZone(env.studioTimeZone);
  if (!start.isValid) return false;
  return start >= now.startOf('day') && (appt.status === 'CONFIRMED' || appt.status === 'PENDING_PAYMENT');
}

export function timeOf(iso: string): string {
  const d = toStudio(iso);
  return d.isValid ? d.toFormat('HH:mm') : '-';
}

/** Salida aproximada "12:30–13:10"; en citas viejas, el fin del turno. */
export function endRangeOf(appt: AppointmentRecord): string {
  if (appt.durationMaxMin == null) return timeOf(appt.endAt);
  const start = toStudio(appt.startAt);
  const { min, max } = apptDurations(appt);
  const a = start.plus({ minutes: min }).toFormat('HH:mm');
  const b = start.plus({ minutes: max }).toFormat('HH:mm');
  return a === b ? a : `${a} – ${b}`;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "martes 8 de diciembre" de un día YYYY-MM-DD, en español. */
export function dayTitle(dayIso: string): string {
  return DateTime.fromISO(dayIso, { zone: env.studioTimeZone }).setLocale('es').toFormat("cccc d 'de' LLLL");
}

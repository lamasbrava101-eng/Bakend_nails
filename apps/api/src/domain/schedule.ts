/**
 * Agenda por horario de atención (carrito). Funciones puras: no leen la BD ni el reloj.
 *
 * Reglas (aprobadas en la Fase 1):
 *  - Horas de inicio cada `slotIntervalMin`, desde la apertura del día.
 *  - Una hora h se ofrece si: h + duraciónMáxima ≤ cierre (la limpieza NO cuenta al final del día),
 *    el rango reservado [h, h + duraciónMáxima + bufferMin) no se cruza con ninguna cita activa
 *    ni con un bloqueo de la administradora, y h es futura.
 *  - La cita reserva [h, h + duraciónMáxima + bufferMin): así el buffer separa a cada clienta de la siguiente.
 * Hora local del estudio: America/Guayaquil (UTC-5, sin horario de verano), como el resto de la API.
 */
import { hhmmToMinutes } from './studioConfig.js';
import { slotStartUtc } from '../utils/time.js';
import type { StudioConfigRecord } from '../types/index.js';

export interface BusyRange {
  startAt: string | Date;
  endAt: string | Date;
}

export interface StartOption {
  start: string; // HH:mm local
  startAt: string; // ISO UTC
  endEarliest: string; // ISO UTC: inicio + duración mínima
  endLatest: string; // ISO UTC: inicio + duración máxima
  reservedUntil: string; // ISO UTC: inicio + duración máxima + limpieza
}

export function minutesToHhmm(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function weekdayOfDate(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Apertura y cierre del día en minutos locales, o null si el estudio no atiende (sin horario o día bloqueado). */
export function openingForDate(cfg: StudioConfigRecord, date: string): { open: number; close: number } | null {
  if (cfg.blockedDates.includes(date)) return null;
  const hours = cfg.openingHours.find((h) => h.day === weekdayOfDate(date));
  if (!hours) return null;
  const open = hhmmToMinutes(hours.open);
  const close = hhmmToMinutes(hours.close);
  return open < close ? { open, close } : null;
}

/**
 * Bloqueos puntuales del día, en minutos locales [inicio, fin).
 * Un bloqueo creado sobre un turno fijo (startTime = inicio de un turno) bloquea el turno completo;
 * cualquier otro bloquea un intervalo de `slotIntervalMin`.
 */
export function blockedIntervals(cfg: StudioConfigRecord, date: string): Array<[number, number]> {
  return cfg.blockedSlots
    .filter((s) => s.date === date)
    .map((s) => {
      const shift = cfg.shifts.find((sh) => sh.active !== false && sh.start === s.startTime);
      const start = hhmmToMinutes(s.startTime);
      const end = shift ? hhmmToMinutes(shift.end) : start + cfg.slotIntervalMin;
      return [start, Math.max(end, start + 1)] as [number, number];
    });
}

/** Horas de inicio posibles del día para una cita de [mínimo, máximo] minutos. */
export function computeStarts(params: {
  cfg: StudioConfigRecord;
  date: string;
  durationMinMin: number;
  durationMaxMin: number;
  busy: BusyRange[];
  now: Date;
}): StartOption[] {
  const { cfg, date, durationMinMin, durationMaxMin, busy, now } = params;
  const opening = openingForDate(cfg, date);
  if (!opening || durationMaxMin <= 0) return [];
  const blocked = blockedIntervals(cfg, date);
  const busyMs = busy.map((b) => [new Date(b.startAt).getTime(), new Date(b.endAt).getTime()] as const);
  const step = cfg.slotIntervalMin;
  const out: StartOption[] = [];

  for (let h = opening.open; h + durationMaxMin <= opening.close; h += step) {
    const reservedEnd = h + durationMaxMin + cfg.bufferMin;
    if (blocked.some(([bs, be]) => h < be && bs < reservedEnd)) continue;

    const startAt = slotStartUtc(date, h);
    const reservedUntil = slotStartUtc(date, reservedEnd);
    if (startAt.getTime() <= now.getTime()) continue;
    const s = startAt.getTime();
    const e = reservedUntil.getTime();
    if (busyMs.some(([bs, be]) => s < be && bs < e)) continue;

    out.push({
      start: minutesToHhmm(h),
      startAt: startAt.toISOString(),
      endEarliest: slotStartUtc(date, h + durationMinMin).toISOString(),
      endLatest: slotStartUtc(date, h + durationMaxMin).toISOString(),
      reservedUntil: reservedUntil.toISOString(),
    });
  }
  return out;
}

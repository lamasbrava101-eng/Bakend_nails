/**
 * P6 — Resumen de caja (GET /reports/cash), solo ADMIN. Decisión d: dos montos por separado.
 *
 *  - deposits: suma de `deposit_amount` de las citas CONFIRMED y COMPLETED. Se usa el depósito COPIADO
 *    en cada cita al reservar, no el actual de studio_config: si el depósito cambia en marzo, el
 *    reporte de enero no se altera.
 *  - completedServices: suma de `price_total` de las citas COMPLETED.
 *  - appointments: cantidad de citas por estado (resumen básico de citas).
 *
 * Fechas: `from`/`to` son días del estudio (America/Guayaquil, UTC-5, sin horario de verano).
 * Se cuenta cada cita por el día en que EMPIEZA: [inicio de `from`, inicio del día siguiente a `to`).
 * Una cita del 31 de enero a las 19:00 (00:00 UTC del 1 de febrero) cuenta en enero.
 */
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../utils/errors.js';
import { localDayStartUtc, toStudyDate } from '../utils/time.js';
import { appointmentRepo } from '../repositories/appointment.repo.js';
import type { AppointmentStatus } from '../types/index.js';

export const STUDIO_TIMEZONE = 'America/Guayaquil';
const MAX_RANGE_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES: AppointmentStatus[] = ['PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'];

export interface CashReport {
  from: string;
  to: string;
  timezone: string;
  currency: 'USD';
  deposits: { total: number; count: number };
  completedServices: { total: number; count: number };
  appointments: { total: number; byStatus: Record<AppointmentStatus, number> };
}

export function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // rechaza 2027-02-30
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Sin parámetros: el mes en curso del estudio (del día 1 a hoy). */
export function resolveRange(from?: string, to?: string, now = new Date()): { from: string; to: string } {
  if (from === undefined && to === undefined) {
    const today = toStudyDate(now);
    return { from: `${today.slice(0, 8)}01`, to: today };
  }
  if (!from || !to || !isRealDate(from) || !isRealDate(to)) {
    throw new AppError('VALIDATION_ERROR', 422, 'Usa from y to con formato YYYY-MM-DD (o ninguno para el mes en curso).');
  }
  if (from > to) throw new AppError('VALIDATION_ERROR', 422, 'from no puede ser posterior a to.');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_RANGE_DAYS) throw new AppError('VALIDATION_ERROR', 422, `El rango máximo es de ${MAX_RANGE_DAYS} días.`);
  return { from, to };
}

export const reportService = {
  async cash(query: { from?: string; to?: string }): Promise<CashReport> {
    const range = resolveRange(query.from, query.to);
    const start = localDayStartUtc(range.from);
    const end = localDayStartUtc(addDays(range.to, 1)); // exclusivo: incluye hasta las 23:59:59.999 de `to`
    const rows = await appointmentRepo.summarizeByStatus(start, end);

    const zero = new Prisma.Decimal(0);
    let deposits = zero;
    let depositCount = 0;
    let completed = zero;
    let completedCount = 0;
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<AppointmentStatus, number>;
    for (const r of rows) {
      byStatus[r.status] = r.count;
      if (r.status === 'CONFIRMED' || r.status === 'COMPLETED') {
        deposits = deposits.plus(r.depositSum ?? zero);
        depositCount += r.count;
      }
      if (r.status === 'COMPLETED') {
        completed = completed.plus(r.priceSum ?? zero);
        completedCount = r.count;
      }
    }

    return {
      ...range,
      timezone: STUDIO_TIMEZONE,
      currency: 'USD',
      // Decimal -> number solo al final, ya redondeado a centavos
      deposits: { total: deposits.toDecimalPlaces(2).toNumber(), count: depositCount },
      completedServices: { total: completed.toDecimalPlaces(2).toNumber(), count: completedCount },
      appointments: { total: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus },
    };
  },
};

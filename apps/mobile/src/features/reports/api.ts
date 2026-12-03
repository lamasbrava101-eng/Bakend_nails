import { apiGet } from '@/api/client';

export type AppointmentStatusKey = 'PENDING_PAYMENT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';

/** Respuesta de GET /reports/cash (P6, solo ADMIN). Montos en USD, ya redondeados a centavos. */
export interface CashReport {
  from: string; // YYYY-MM-DD (día del estudio)
  to: string;
  timezone: string; // America/Guayaquil
  currency: 'USD';
  /** Depósitos de citas confirmadas y completadas (depósito copiado al reservar). */
  deposits: { total: number; count: number };
  /** Precio total de las citas completadas. */
  completedServices: { total: number; count: number };
  appointments: { total: number; byStatus: Record<AppointmentStatusKey, number> };
}

export async function getCashReport(from: string, to: string): Promise<CashReport> {
  return apiGet<CashReport>(`/reports/cash?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}

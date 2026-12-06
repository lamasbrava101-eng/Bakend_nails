import { apiGet, apiPatch, apiPost, apiPut } from '@/api/client';
import type {
  AppointmentRecord,
  AvailabilityResponse,
  CreateAppointmentPayload,
  CreateCartAppointmentPayload,
  StudioConfigRecord,
  UploadVoucherPayload,
} from './types';

export async function getAvailability(date: string, durationMin?: number): Promise<AvailabilityResponse> {
  const q = durationMin && durationMin > 0 ? `&durationMin=${encodeURIComponent(String(durationMin))}` : '';
  return apiGet<AvailabilityResponse>(`/availability?date=${encodeURIComponent(date)}${q}`);
}

/** Horas de inicio posibles para una duración (carrito). */
export async function getStartTimes(date: string, durationMinMin: number, durationMaxMin: number): Promise<AvailabilityResponse> {
  const qs = new URLSearchParams({ date, durationMinMin: String(durationMinMin), durationMaxMin: String(durationMaxMin) });
  return apiGet<AvailabilityResponse>(`/availability?${qs.toString()}`);
}

export async function createCartAppointment(payload: CreateCartAppointmentPayload): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>('/appointments', payload);
}

/** Detalle de una cita propia (la API exige sesión de la dueña o staff). */
export async function getAppointment(id: string): Promise<AppointmentRecord> {
  return apiGet<AppointmentRecord>(`/appointments/${encodeURIComponent(id)}`);
}

export async function getStudioConfig(): Promise<StudioConfigRecord> {
  return apiGet<StudioConfigRecord>('/studio-config');
}

export async function createAppointment(payload: CreateAppointmentPayload): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>('/appointments', payload);
}

export async function uploadVoucher(appointmentId: string, payload: UploadVoucherPayload): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>(`/appointments/${appointmentId}/voucher`, payload);
}

export async function updateStudioConfig(payload: Partial<StudioConfigRecord>): Promise<StudioConfigRecord> {
  return apiPut<StudioConfigRecord>('/studio-config', payload);
}

export async function getStaffAppointments(params?: { date?: string; status?: string }): Promise<AppointmentRecord[]> {
  const qs = new URLSearchParams();
  if (params?.date) qs.set('date', params.date);
  if (params?.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiGet<AppointmentRecord[]>(`/appointments${suffix}`);
}

export async function getMyAppointments(): Promise<AppointmentRecord[]> {
  return apiGet<AppointmentRecord[]>('/my-appointments');
}

export async function cancelMyAppointment(id: string, reason?: string): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>(`/my-appointments/${id}/cancel`, reason ? { reason } : {});
}

export async function completeAppointmentWork(
  id: string,
  payload: { workNotes?: string; attendedShift?: string; attendedAt?: string },
): Promise<AppointmentRecord> {
  return apiPatch<AppointmentRecord>(`/appointments/${id}/complete`, payload);
}

/** Staff: aprueba el comprobante de anticipo (PENDING_PAYMENT -> CONFIRMED). */
export async function approveAppointment(id: string): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>(`/appointments/${id}/approve`, {});
}

/** Staff: rechaza el comprobante de anticipo (PENDING_PAYMENT -> CANCELLED). */
export async function rejectAppointment(id: string): Promise<AppointmentRecord> {
  return apiPost<AppointmentRecord>(`/appointments/${id}/reject`, {});
}

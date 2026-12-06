import { apiGet, apiJson, apiPost } from '@/api/client';

/** Fase 4.7: aviso de la cita (anticipo aprobado o comprobante rechazado), hasta que la clienta abre la cita. */
export interface ClientNotice {
  id: string;
  appointmentId: string;
  kind: 'CONFIRMED' | 'REJECTED';
  notifiedAt: string;
  appointment: { serviceName: string; services: string[]; startAt: string; status: string };
}

export function getMyNotices(): Promise<ClientNotice[]> {
  return apiGet<ClientNotice[]>('/me/notifications');
}

export function markNoticesSeen(appointmentId: string): Promise<{ updated: number }> {
  return apiPost<{ updated: number }>('/me/notifications/seen', { appointmentId });
}

export function registerPushToken(token: string, platform: 'ios' | 'android'): Promise<unknown> {
  return apiPost('/me/push-tokens', { token, platform });
}

export function removePushToken(token: string): Promise<unknown> {
  return apiJson('/me/push-tokens', { method: 'DELETE', body: JSON.stringify({ token }) });
}

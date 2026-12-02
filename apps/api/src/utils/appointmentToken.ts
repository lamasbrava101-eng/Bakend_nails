/**
 * Token de reserva (P5, RN-01): permite a una clienta SIN sesión ver su cita y subir su comprobante.
 * 256 bits aleatorios; se entrega una sola vez (respuesta de POST /appointments) y la BD guarda solo su SHA-256.
 * Viaja en el header `X-Appointment-Token` (no en la URL: las URLs quedan en logs e historiales).
 */
import { createHash, randomBytes } from 'node:crypto';

export const APPOINTMENT_TOKEN_HEADER = 'x-appointment-token';

export function newAppointmentToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashAppointmentToken(token) };
}

export function hashAppointmentToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

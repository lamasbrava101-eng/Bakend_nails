import { apiGet, apiPost } from '@/api/client';

/** Manicurista con cuenta (GET /admin/staff, solo ADMIN). Sin contraseña ni datos sensibles. */
export interface StaffMember {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  createdAt: string;
}

export interface CreateStaffPayload {
  firstName: string;
  lastName?: string;
  email: string;
  phone: string;
  /** Contraseña temporal: la manicurista puede cambiarla con "¿Olvidaste tu contraseña?". */
  password: string;
}

export const STAFF_KEY = ['admin', 'staff'] as const;

export async function getStaff(): Promise<StaffMember[]> {
  return apiGet<StaffMember[]>('/admin/staff');
}

export async function createStaff(payload: CreateStaffPayload): Promise<StaffMember> {
  return apiPost<StaffMember>('/admin/staff', payload);
}

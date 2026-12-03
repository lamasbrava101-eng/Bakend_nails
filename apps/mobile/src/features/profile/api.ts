import { apiGet, apiPut } from '@/api/client';
import type { AuthUser } from '@/types/auth';

export interface TechSheet {
  id: string;
  clientId: string;
  allergies: string | null;
  updatedAt: string;
}

export interface UpdateMePayload {
  firstName?: string;
  lastName?: string;
  phone?: string;
}

export interface UpdateTechSheetPayload {
  allergies?: string | null;
}

export interface AdminClientHistoryItem {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  serviceName: string;
  length: string;
  lengthName: string;
  addons: string[];
  withRemoval: boolean;
  status: string;
  workNotes?: string | null;
  attendedShift?: string | null;
  attendedAt?: string | null;
  createdAt: string;
}

export interface AdminClient {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  allergies: string | null;
  totalAppointments?: number;
  confirmedOrCompletedCount?: number;
  history?: AdminClientHistoryItem[];
}

export async function getAdminClients(): Promise<AdminClient[]> {
  return apiGet<AdminClient[]>('/admin/clients');
}

export async function getMe(): Promise<AuthUser> {
  return apiGet<AuthUser>('/me');
}

export async function updateMe(payload: UpdateMePayload): Promise<AuthUser> {
  return apiPut<AuthUser>('/me', payload);
}

export async function getTechSheet(clientId: string): Promise<TechSheet> {
  return apiGet<TechSheet>(`/clients/${clientId}/tech-sheet`);
}

export async function updateTechSheet(clientId: string, payload: UpdateTechSheetPayload): Promise<TechSheet> {
  return apiPut<TechSheet>(`/clients/${clientId}/tech-sheet`, payload);
}

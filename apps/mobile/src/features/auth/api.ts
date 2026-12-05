import { apiPost } from '@/api/client';
import type { AuthSession, AuthUser } from '@/types/auth';

export interface RegisterPayload {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
}

export interface ForgotPasswordResult {
  message: string;
  resetToken?: string;
}

export interface ResetPasswordResult {
  message: string;
}

export async function loginApi(email: string, password: string): Promise<AuthSession> {
  return apiPost<AuthSession>('/auth/login', { email, password });
}

export async function registerApi(payload: RegisterPayload): Promise<{ user: AuthUser }> {
  return apiPost<{ user: AuthUser }>('/auth/register', payload);
}

export async function forgotPasswordApi(email: string): Promise<ForgotPasswordResult> {
  return apiPost<ForgotPasswordResult>('/auth/forgot-password', { email });
}

export async function resetPasswordApi(email: string, token: string, password: string): Promise<ResetPasswordResult> {
  return apiPost<ResetPasswordResult>('/auth/reset-password', { email, token, password });
}

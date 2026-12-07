import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { usersRepo } from '../repositories/users.repo.js';
import { refreshTokensRepo } from '../repositories/refreshTokens.repo.js';
import { passwordResetTokensRepo } from '../repositories/passwordResetTokens.repo.js';
import { signAccessToken } from '../utils/jwt.js';
import { mailProvider, sendPasswordResetEmail } from '../utils/mailer.js';
import type { UserRecord } from '../types/index.js';

function toPublicUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
  };
}

export const authService = {
  async register(input: {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
  }) {
    const existing = await usersRepo.findByEmail(input.email);
    if (existing) {
      throw new AppError('VALIDATION_ERROR', 409, 'Email already in use');
    }
    const user = await usersRepo.create({
      email: input.email,
      password: input.password,
      role: 'CLIENT',
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      phone: input.phone ?? null,
    }); // crea también la ficha técnica vacía (misma sentencia)
    return { user: toPublicUser(user) };
  },

  async login(email: string, password: string) {
    const user = await usersRepo.findByEmail(email);
    if (!user || user.deletedAt) {
      throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid credentials');
    }
    const ok = await usersRepo.verifyPassword(user, password);
    if (!ok) {
      throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid credentials');
    }
    const accessToken = signAccessToken({ sub: user.id, role: user.role, email: user.email });
    const expiresAt = new Date(Date.now() + env.refreshExpiresDays * 24 * 60 * 60 * 1000);
    const { token: refreshToken } = await refreshTokensRepo.create(user.id, expiresAt);
    return { accessToken, refreshToken, user: toPublicUser(user) };
  },

  async refresh(refreshToken: string | undefined) {
    if (!refreshToken) {
      throw new AppError('UNAUTHORIZED', 401, 'Missing refresh token');
    }
    const record = await refreshTokensRepo.findByToken(refreshToken);
    if (!record || record.revokedAt || new Date(record.expiresAt).getTime() < Date.now()) {
      throw new AppError('UNAUTHORIZED', 401, 'Invalid or expired refresh token');
    }
    const user = await usersRepo.findById(record.userId);
    if (!user || user.deletedAt) {
      throw new AppError('UNAUTHORIZED', 401, 'Invalid refresh token');
    }
    // Rotación atómica: si otra petición ya revocó este token, esta pierde (no se emiten dos sesiones)
    const revoked = await refreshTokensRepo.revoke(record.id);
    if (!revoked) {
      throw new AppError('UNAUTHORIZED', 401, 'Invalid or expired refresh token');
    }
    const accessToken = signAccessToken({ sub: user.id, role: user.role, email: user.email });
    const expiresAt = new Date(Date.now() + env.refreshExpiresDays * 24 * 60 * 60 * 1000);
    const { token: newRefresh } = await refreshTokensRepo.create(user.id, expiresAt);
    return { accessToken, refreshToken: newRefresh, user: toPublicUser(user) };
  },

  async logout(refreshToken: string | undefined) {
    if (refreshToken) {
      await refreshTokensRepo.revokeByToken(refreshToken);
    }
  },

  async forgotPassword(email: string) {
    const exposeToken = env.nodeEnv !== 'production' || process.env.EXPOSE_RESET_TOKEN === 'true';
    // Sin proveedor de correo el código nunca llegaría: se avisa claro en vez de fingir que se envió.
    // Se revisa ANTES de buscar a la usuaria, así la respuesta es igual exista o no el correo (sin enumeración).
    if (!exposeToken && !mailProvider()) {
      throw new AppError(
        'MAIL_UNAVAILABLE',
        503,
        'No pudimos enviar el correo de recuperación en este momento. Inténtalo más tarde o escríbenos por WhatsApp.',
      );
    }
    const user = await usersRepo.findByEmail(email);
    // Always return generic success to avoid user enumeration
    if (!user || user.deletedAt) {
      return { message: 'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.' };
    }
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 min
    const { token } = await passwordResetTokensRepo.create(user.id, expiresAt);
    // Si el proveedor rechaza este envío (p. ej. Resend sin dominio a otro destinatario), la respuesta NO cambia:
    // decir "falló" solo para correos registrados revelaría quién tiene cuenta. El motivo queda en el log.
    await sendPasswordResetEmail(user.email, token);
    return {
      message: 'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.',
      ...(exposeToken ? { resetToken: token } : {}),
    };
  },

  async resetPassword(email: string, code: string, newPassword: string) {
    const invalid = () =>
      new AppError('VALIDATION_ERROR', 400, 'El código es incorrecto o expiró. Solicita un código nuevo.');
    const user = await usersRepo.findByEmail(email);
    if (!user || user.deletedAt) throw invalid();
    const record = await passwordResetTokensRepo.findByCode(user.id, code.trim());
    if (!record || record.usedAt || new Date(record.expiresAt).getTime() < Date.now()) {
      // Un intento fallido anula el código vigente: con 6 dígitos no se puede probar al azar
      await passwordResetTokensRepo.invalidateAll(user.id);
      throw invalid();
    }
    // Primero se "reclama" el código (solo una petición puede hacerlo) y luego se cambia la clave
    const claimed = await passwordResetTokensRepo.markUsed(record.id);
    if (!claimed) {
      throw new AppError('VALIDATION_ERROR', 400, 'El código de recuperación es inválido o ha expirado');
    }
    await usersRepo.updatePassword(user.id, newPassword);
    return { message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.' };
  },
};
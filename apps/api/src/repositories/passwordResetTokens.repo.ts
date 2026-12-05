import crypto from 'node:crypto';
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUuid } from '../db/mappers.js';
import type { PasswordResetToken } from '../generated/prisma/client.js';
import type { PasswordResetTokenRecord } from '../types/index.js';

/** El código (6 dígitos) se guarda como hash junto al id de la usuaria: dos usuarias pueden tener el mismo código. */
function hashCode(userId: string, code: string): string {
  return crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');
}

function newCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function toRecord(r: PasswordResetToken): PasswordResetTokenRecord {
  return {
    id: r.id,
    userId: r.userId,
    tokenHash: r.tokenHash,
    expiresAt: iso(r.expiresAt),
    usedAt: isoOrNull(r.usedAt),
    createdAt: iso(r.createdAt),
  };
}

export const passwordResetTokensRepo = {
  /** Invalida los códigos anteriores sin usar y crea uno nuevo, en una transacción. */
  async create(userId: string, expiresAt: Date): Promise<{ record: PasswordResetTokenRecord; token: string }> {
    const token = newCode();
    const db = getPrisma();
    const [, row] = await db.$transaction([
      db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
      db.passwordResetToken.create({ data: { userId, tokenHash: hashCode(userId, token), expiresAt } }),
    ]);
    return { record: toRecord(row), token };
  },

  async findByCode(userId: string, code: string): Promise<PasswordResetTokenRecord | null> {
    const row = await getPrisma().passwordResetToken.findUnique({ where: { tokenHash: hashCode(userId, code) } });
    return row && row.userId === userId ? toRecord(row) : null;
  },

  /** Anula todos los códigos pendientes de la usuaria (tras un intento fallido: evita adivinar por fuerza bruta). */
  async invalidateAll(userId: string): Promise<void> {
    await getPrisma().passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  },

  /** Marca el código como usado solo si no lo estaba. false = otro proceso ya lo consumió. */
  async markUsed(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().passwordResetToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1;
  },
};

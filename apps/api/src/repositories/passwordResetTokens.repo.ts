import crypto from 'node:crypto';
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUuid } from '../db/mappers.js';
import type { PasswordResetToken } from '../generated/prisma/client.js';
import type { PasswordResetTokenRecord } from '../types/index.js';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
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
    const token = crypto.randomBytes(32).toString('hex');
    const db = getPrisma();
    const [, row] = await db.$transaction([
      db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
      db.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt } }),
    ]);
    return { record: toRecord(row), token };
  },

  async findByToken(token: string): Promise<PasswordResetTokenRecord | null> {
    const row = await getPrisma().passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
    return row ? toRecord(row) : null;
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

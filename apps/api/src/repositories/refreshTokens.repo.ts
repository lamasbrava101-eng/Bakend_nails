import crypto from 'node:crypto';
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUuid } from '../db/mappers.js';
import type { RefreshToken } from '../generated/prisma/client.js';
import type { RefreshTokenRecord } from '../types/index.js';

/** RN-03: en BD solo se guarda el hash SHA-256 del refresh token, nunca el token. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function toRecord(r: RefreshToken): RefreshTokenRecord {
  return {
    id: r.id,
    userId: r.userId,
    tokenHash: r.tokenHash,
    expiresAt: iso(r.expiresAt),
    revokedAt: isoOrNull(r.revokedAt),
    createdAt: iso(r.createdAt),
  };
}

export const refreshTokensRepo = {
  async create(userId: string, expiresAt: Date): Promise<{ record: RefreshTokenRecord; token: string }> {
    const token = crypto.randomBytes(48).toString('hex');
    const row = await getPrisma().refreshToken.create({
      data: { userId, tokenHash: hashToken(token), expiresAt },
    });
    return { record: toRecord(row), token };
  },

  async findByToken(token: string): Promise<RefreshTokenRecord | null> {
    const row = await getPrisma().refreshToken.findUnique({ where: { tokenHash: hashToken(token) } });
    return row ? toRecord(row) : null;
  },

  /**
   * Revoca el token solo si sigue activo. Devuelve false si ya estaba revocado:
   * con dos /refresh simultáneos del mismo token, solo uno gana la rotación.
   */
  async revoke(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  },

  async revokeByToken(token: string): Promise<void> {
    await getPrisma().refreshToken.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};

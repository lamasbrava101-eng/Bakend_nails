import bcrypt from 'bcryptjs';
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUniqueViolation, isUuid } from '../db/mappers.js';
import type { User } from '../generated/prisma/client.js';
import type { UserRecord, Role } from '../types/index.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

function toRecord(u: User): UserRecord {
  return {
    id: u.id,
    email: u.email,
    passwordHash: u.passwordHash,
    role: u.role,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    createdAt: iso(u.createdAt),
    deletedAt: isoOrNull(u.deletedAt),
  };
}

export const usersRepo = {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const u = await getPrisma().user.findUnique({ where: { email: email.toLowerCase() } });
    return u ? toRecord(u) : null;
  },

  async findById(id: string): Promise<UserRecord | null> {
    if (!isUuid(id)) return null;
    const u = await getPrisma().user.findUnique({ where: { id } });
    return u ? toRecord(u) : null;
  },

  /**
   * Crea la usuaria y su ficha técnica vacía en una sola sentencia (atómico).
   * El UNIQUE(email) de la BD resuelve registros simultáneos con el mismo correo.
   */
  async create(input: {
    email: string;
    password: string;
    role: Role;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
  }): Promise<UserRecord> {
    const passwordHash = await bcrypt.hash(input.password, env.bcryptRounds);
    try {
      const u = await getPrisma().user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash,
          role: input.role,
          firstName: input.firstName ?? null,
          lastName: input.lastName ?? null,
          phone: input.phone ?? null,
          techSheet: { create: {} },
        },
      });
      return toRecord(u);
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError('VALIDATION_ERROR', 409, 'Email already in use');
      throw e;
    }
  },

  async update(id: string, patch: Partial<Pick<UserRecord, 'firstName' | 'lastName' | 'phone'>>): Promise<UserRecord | null> {
    if (!isUuid(id)) return null;
    const data: Partial<Pick<User, 'firstName' | 'lastName' | 'phone'>> = {};
    if (patch.firstName !== undefined) data.firstName = patch.firstName ?? null;
    if (patch.lastName !== undefined) data.lastName = patch.lastName ?? null;
    if (patch.phone !== undefined) data.phone = patch.phone ?? null;
    const { count } = await getPrisma().user.updateMany({ where: { id }, data });
    return count === 0 ? null : this.findById(id);
  },

  async listClients(): Promise<UserRecord[]> {
    const rows = await getPrisma().user.findMany({
      where: { role: 'CLIENT', deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRecord);
  },

  /** Usuarias vigentes de un rol, de la más nueva a la más antigua (Equipo). */
  async listByRole(role: Role): Promise<UserRecord[]> {
    const rows = await getPrisma().user.findMany({
      where: { role, deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toRecord);
  },

  async updatePassword(id: string, password: string): Promise<UserRecord | null> {
    if (!isUuid(id)) return null;
    const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
    const { count } = await getPrisma().user.updateMany({ where: { id }, data: { passwordHash } });
    return count === 0 ? null : this.findById(id);
  },

  async verifyPassword(user: UserRecord, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.passwordHash);
  },
};

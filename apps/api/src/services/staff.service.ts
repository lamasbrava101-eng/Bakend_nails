/**
 * Equipo (solo ADMIN): ver y crear cuentas de manicuristas.
 * Nunca devuelve la contraseña ni su hash, y nada de esto se escribe en los logs.
 */
import { usersRepo } from '../repositories/users.repo.js';
import type { UserRecord } from '../types/index.js';
import type { CreateStaffInput } from '../validators/staff.validators.js';

export interface StaffMember {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  createdAt: string;
}

function toStaffMember(u: UserRecord): StaffMember {
  return {
    id: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    email: u.email,
    phone: u.phone,
    createdAt: u.createdAt,
  };
}

export const staffService = {
  /** Manicuristas con cuenta (sin las borradas), de la más nueva a la más antigua. */
  async listManicurists(): Promise<StaffMember[]> {
    const users = await usersRepo.listByRole('MANICURIST');
    return users.map(toStaffMember);
  },

  /** Crea la cuenta con rol MANICURIST. Correo repetido → 409 (lo resuelve también el UNIQUE de la BD). */
  async createManicurist(input: CreateStaffInput): Promise<StaffMember> {
    const user = await usersRepo.create({
      email: input.email,
      password: input.password,
      role: 'MANICURIST',
      firstName: input.firstName,
      lastName: input.lastName?.trim() ? input.lastName.trim() : null,
      phone: input.phone,
    });
    return toStaffMember(user);
  },
};

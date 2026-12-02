/**
 * Semillas idempotentes en PostgreSQL. Se ejecutan al arrancar la API, con `npm run db:seed`
 * y en cada reinicio de datos de las pruebas. Solo crean lo que falta: nunca sobrescriben
 * contraseñas ni datos editados por la administradora.
 *
 * Contraseñas de las usuarias semilla:
 *  - Producción (NODE_ENV=production): SOLO desde SEED_ADMIN_PASSWORD, SEED_MANICURIST_PASSWORD,
 *    SEED_CLIENT_PASSWORD. Si una falta, esa usuaria no se crea (nunca claves por defecto en producción).
 *  - Desarrollo y pruebas: si no hay variable, se usa la clave de desarrollo histórica.
 */
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { getPrisma } from './prisma.js';
import type { Role } from '../types/index.js';

interface SeedUser {
  email: string;
  role: Role;
  firstName: string;
  passwordEnv: string;
  devPassword: string;
}

export const SEED_USERS: readonly SeedUser[] = [
  { email: 'admin@nailstudio.com', role: 'ADMIN', firstName: 'Administradora', passwordEnv: 'SEED_ADMIN_PASSWORD', devPassword: 'Admin1234' },
  { email: 'manicurist@nailstudio.com', role: 'MANICURIST', firstName: 'Manicurista', passwordEnv: 'SEED_MANICURIST_PASSWORD', devPassword: 'Manicura1234' },
  { email: 'clienta@nailstudio.com', role: 'CLIENT', firstName: 'Clienta', passwordEnv: 'SEED_CLIENT_PASSWORD', devPassword: 'Clienta1234' },
];

function seedPassword(u: SeedUser): string | null {
  const fromEnv = process.env[u.passwordEnv];
  if (fromEnv) return fromEnv;
  return env.nodeEnv === 'production' ? null : u.devPassword;
}

// bcrypt es lento a propósito; en pruebas se re-siembra antes de cada caso, así que se memoriza el hash.
const hashCache = new Map<string, string>();
async function hashOnce(password: string): Promise<string> {
  const cached = hashCache.get(password);
  if (cached) return cached;
  const hash = await bcrypt.hash(password, env.bcryptRounds);
  hashCache.set(password, hash);
  return hash;
}

/** Crea las usuarias semilla que falten (con su ficha técnica). Devuelve cuántas creó. */
export async function seedUsers(): Promise<number> {
  const db = getPrisma();
  let created = 0;
  for (const u of SEED_USERS) {
    const password = seedPassword(u);
    if (!password) continue;
    const exists = await db.user.findUnique({ where: { email: u.email }, select: { id: true } });
    if (exists) continue;
    await db.user.create({
      data: {
        email: u.email,
        role: u.role,
        firstName: u.firstName,
        passwordHash: await hashOnce(password),
        techSheet: { create: {} },
      },
    });
    created += 1;
  }
  return created;
}

/** Punto único de siembra. P3 agrega catálogo y configuración del estudio. */
export async function seedAll(): Promise<{ users: number }> {
  return { users: await seedUsers() };
}

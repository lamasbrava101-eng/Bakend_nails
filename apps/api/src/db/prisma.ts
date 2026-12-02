/**
 * Cliente Prisma único para la API (Prisma 7 + adaptador node-postgres).
 *
 * - Se crea de forma perezosa: importar este módulo no abre conexiones ni exige DATABASE_URL,
 *   así los módulos que aún usan el store en memoria siguen funcionando durante la migración (P2–P4).
 * - Supabase: DATABASE_URL debe ser la cadena del pooler (puerto 6543) en producción.
 *   Las migraciones usan DIRECT_URL (ver prisma.config.ts).
 * - Nunca registrar la cadena de conexión (contiene la contraseña).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

let client: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (client) return client;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing required env var: DATABASE_URL');
  }
  client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  return client;
}

/** Cierra la conexión (pruebas y apagado ordenado del servidor). */
export async function disconnectPrisma(): Promise<void> {
  if (!client) return;
  await client.$disconnect();
  client = null;
}

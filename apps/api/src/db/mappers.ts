/**
 * Conversión fila de Prisma -> tipo de dominio (src/types).
 * Regla del Módulo 5: los repositorios devuelven SIEMPRE los mismos tipos que el store en memoria,
 * para que servicios, controladores y el contrato JSON de /api/v1 no cambien:
 *   Decimal -> number   ·   Date -> string ISO 8601 (UTC)
 */
import { Prisma } from '../generated/prisma/client.js';

export function iso(d: Date): string {
  return d.toISOString();
}

export function isoOrNull(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

export function num(d: Prisma.Decimal): number {
  return d.toNumber();
}

export function numOrNull(d: Prisma.Decimal | null | undefined): number | null {
  return d == null ? null : d.toNumber();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * RN-01: un id con formato inválido se trata como "no existe".
 * Las columnas son `uuid` en Postgres: sin esta guarda, `'abc'` produce un error de BD (500).
 * Los repositorios la usan antes de consultar y devuelven null -> la API responde 404.
 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Violación de restricción UNIQUE (P2002). */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

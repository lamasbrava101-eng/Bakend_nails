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

/**
 * RN-04: violación de la restricción EXCLUDE "appointments_no_overlap" (Postgres 23P01).
 * Prisma 7 + adaptador pg la entrega como P2039 con el código original en
 * meta.driverAdapterError.cause.code (verificado contra Postgres 17).
 */
export function isOverlapViolation(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const cause = (e.meta as { driverAdapterError?: { cause?: { code?: string; message?: string } } } | undefined)
    ?.driverAdapterError?.cause;
  return cause?.code === '23P01' && String(cause.message ?? '').includes('appointments_no_overlap');
}

/**
 * Postgres abortó la operación por deadlock (40P01) o conflicto de serialización (40001): Prisma P2034.
 * Con la restricción EXCLUDE pasa cuando varios INSERT del mismo turno se esperan entre sí;
 * la operación abortada se puede reintentar sin riesgo (verificado contra Postgres 17).
 */
export function isWriteConflict(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034';
}

/** Violación de una restricción CHECK (Postgres 23514), p. ej. el rango de duración de un servicio. */
export function isCheckViolation(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const cause = (e.meta as { driverAdapterError?: { cause?: { code?: string } } } | undefined)?.driverAdapterError?.cause;
  return cause?.code === '23514' || /check constraint/i.test(e.message);
}

/** Violación de restricción UNIQUE (P2002). */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

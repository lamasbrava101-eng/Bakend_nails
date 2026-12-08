/**
 * Finanzas (solo ADMIN) sobre PostgreSQL: registros manuales (clientas sin cita y egresos) con borrado lógico,
 * más las consultas de citas que alimentan el resumen. Decimal se convierte a number en el servicio, al final.
 */
import { getPrisma } from '../db/prisma.js';
import { iso, isUuid, num } from '../db/mappers.js';
import type { FinanceEntry, Prisma } from '../generated/prisma/client.js';

export type FinanceKind = 'WALK_IN' | 'EXPENSE';

export interface FinanceEntryRecord {
  id: string;
  kind: FinanceKind;
  category: string | null;
  amount: number;
  /** Día del estudio, YYYY-MM-DD. */
  date: string;
  clientName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  /** Solo egresos: qué se compró (null en egresos anteriores a este campo). */
  itemName: string | null;
  quantity: number | null;
  storeName: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** YYYY-MM-DD <-> columna DATE (Prisma la trae como medianoche UTC). */
export function dateToDb(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}
function dateFromDb(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toFinanceRecord(e: FinanceEntry): FinanceEntryRecord {
  return {
    id: e.id,
    kind: e.kind as FinanceKind,
    category: e.category,
    amount: num(e.amount),
    date: dateFromDb(e.entryDate),
    clientName: e.clientName,
    serviceId: e.serviceId,
    serviceName: e.serviceName,
    itemName: e.itemName,
    quantity: e.quantity,
    storeName: e.storeName,
    note: e.note,
    createdAt: iso(e.createdAt),
    updatedAt: iso(e.updatedAt),
  };
}

export const financeRepo = {
  /** Registros vigentes cuyo día está en [from, to] (ambos incluidos). Filas crudas: los montos siguen en Decimal. */
  async listEntries(from: string, to: string): Promise<FinanceEntry[]> {
    return getPrisma().financeEntry.findMany({
      where: { deletedAt: null, entryDate: { gte: dateToDb(from), lte: dateToDb(to) } },
      orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
    });
  },

  /** Registro vigente; null si el id no es UUID, no existe o está borrado (la API responde 404). */
  async findActive(id: string): Promise<FinanceEntry | null> {
    if (!isUuid(id)) return null;
    return getPrisma().financeEntry.findFirst({ where: { id, deletedAt: null } });
  },

  async create(data: Prisma.FinanceEntryUncheckedCreateInput): Promise<FinanceEntry> {
    return getPrisma().financeEntry.create({ data });
  },

  /** Actualiza solo si sigue vigente (condición en el mismo UPDATE: nunca "leer y luego escribir"). */
  async updateActive(id: string, data: Prisma.FinanceEntryUncheckedUpdateManyInput): Promise<FinanceEntry | null> {
    if (!isUuid(id)) return null;
    const { count } = await getPrisma().financeEntry.updateMany({ where: { id, deletedAt: null }, data });
    if (count === 0) return null;
    return getPrisma().financeEntry.findUnique({ where: { id } });
  },

  /** Borrado lógico; false si no existía o ya estaba borrado. */
  async softDelete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().financeEntry.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return count === 1;
  },

  /** Servicio del catálogo vigente (para copiar su nombre en una clienta sin cita). */
  async findService(id: string): Promise<{ id: string; name: string } | null> {
    if (!isUuid(id)) return null;
    return getPrisma().catalogService.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
  },

  /** Citas atendidas (COMPLETED) que EMPIEZAN en [start, end), para la lista de ingresos. */
  async completedAppointments(start: Date, end: Date) {
    return getPrisma().appointment.findMany({
      where: { deletedAt: null, status: 'COMPLETED', startAt: { gte: start, lt: end } },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        startAt: true,
        clientName: true,
        serviceName: true,
        priceTotal: true,
        items: { select: { serviceName: true }, orderBy: { sortOrder: 'asc' } },
      },
    });
  },

  /** Anticipos recibidos de citas confirmadas que aún no se atienden (empiezan en [start, end)). */
  async confirmedDeposits(start: Date, end: Date) {
    const r = await getPrisma().appointment.aggregate({
      where: { deletedAt: null, status: 'CONFIRMED', startAt: { gte: start, lt: end } },
      _sum: { depositAmount: true },
      _count: { _all: true },
    });
    return { sum: r._sum.depositAmount, count: r._count._all };
  },
};

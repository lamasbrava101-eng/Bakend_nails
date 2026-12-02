/**
 * Inventario sobre PostgreSQL (P4). Borrado lógico; cantidades y costos Decimal(10,2) -> number.
 */
import { getPrisma } from '../db/prisma.js';
import { iso, isoOrNull, isUuid, num, numOrNull } from '../db/mappers.js';
import { AppError } from '../utils/errors.js';
import type { InventoryItem, Prisma } from '../generated/prisma/client.js';
import type { InventoryItemRecord } from '../types/index.js';

export type InventoryInput = Omit<InventoryItemRecord, 'id' | 'createdAt' | 'deletedAt'>;

function toRecord(i: InventoryItem): InventoryItemRecord {
  return {
    id: i.id,
    name: i.name,
    brand: i.brand,
    quantity: num(i.quantity),
    unit: i.unit,
    cost: num(i.cost),
    purchasedAt: isoOrNull(i.purchasedAt),
    notes: i.notes,
    criticalThreshold: numOrNull(i.criticalThreshold),
    createdAt: iso(i.createdAt),
    deletedAt: isoOrNull(i.deletedAt),
  };
}

/** purchased_at es timestamptz: un texto que no es fecha daría 500, se rechaza con 422. */
function toDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === '') return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) throw new AppError('VALIDATION_ERROR', 422, 'Invalid purchasedAt');
  return d;
}

function toData(p: Partial<InventoryInput>): Prisma.InventoryItemUpdateManyMutationInput {
  const d: Prisma.InventoryItemUpdateManyMutationInput = {};
  if (p.name !== undefined) d.name = p.name;
  if (p.brand !== undefined) d.brand = p.brand;
  if (p.quantity !== undefined) d.quantity = p.quantity;
  if (p.unit !== undefined) d.unit = p.unit;
  if (p.cost !== undefined) d.cost = p.cost;
  if (p.purchasedAt !== undefined) d.purchasedAt = toDate(p.purchasedAt);
  if (p.notes !== undefined) d.notes = p.notes;
  if (p.criticalThreshold !== undefined) d.criticalThreshold = p.criticalThreshold;
  return d;
}

export const inventoryRepo = {
  async list(includeDeleted = false): Promise<InventoryItemRecord[]> {
    const rows = await getPrisma().inventoryItem.findMany({
      where: includeDeleted ? {} : { deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRecord);
  },

  async find(id: string): Promise<InventoryItemRecord | null> {
    if (!isUuid(id)) return null;
    const i = await getPrisma().inventoryItem.findFirst({ where: { id, deletedAt: null } });
    return i ? toRecord(i) : null;
  },

  async create(input: InventoryInput): Promise<InventoryItemRecord> {
    const i = await getPrisma().inventoryItem.create({
      data: {
        name: input.name,
        brand: input.brand,
        quantity: input.quantity,
        unit: input.unit,
        cost: input.cost,
        purchasedAt: toDate(input.purchasedAt) ?? null,
        notes: input.notes,
        criticalThreshold: input.criticalThreshold,
      },
    });
    return toRecord(i);
  },

  async update(id: string, patch: Partial<InventoryInput>): Promise<InventoryItemRecord | null> {
    if (!isUuid(id)) return null;
    const { count } = await getPrisma().inventoryItem.updateMany({ where: { id, deletedAt: null }, data: toData(patch) });
    return count === 0 ? null : this.find(id);
  },

  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().inventoryItem.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return count === 1;
  },
};

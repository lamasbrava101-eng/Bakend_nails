import { getPrisma } from '../db/prisma.js';
import { isCheckViolation, isUniqueViolation, isUuid, num } from '../db/mappers.js';
import type { CatalogEffect, CatalogService, NailLength } from '../generated/prisma/client.js';
import { AppError } from '../utils/errors.js';
import type {
  CatalogServiceRecord,
  CatalogEffectRecord,
  NailLengthRecord,
  ServiceCategory,
  EffectType,
} from '../types/index.js';
import type {
  CreateServiceInput,
  UpdateServiceInput,
  CreateEffectInput,
  UpdateEffectInput,
  CreateLengthInput,
  UpdateLengthInput,
} from '../validators/catalog.validators.js';

function serviceRecord(s: CatalogService): CatalogServiceRecord {
  return {
    id: s.id,
    name: s.name,
    category: s.category,
    description: s.description,
    imageUrl: s.imageUrl,
    basePrice: num(s.basePrice),
    baseDurationMin: s.baseDurationMin,
    removalPrice: num(s.removalPrice),
    removalDurationMin: s.removalDurationMin,
    active: s.active,
    area: s.area,
    durationMinMin: s.durationMinMin,
    durationMaxMin: s.durationMaxMin,
  };
}

/**
 * Rango de duración final de un servicio. Compatibilidad: si solo llega `baseDurationMin` (app/web viejas),
 * mínimo = máximo = esa duración. `baseDurationMin` siempre se guarda igual al máximo.
 */
function resolveDurations(
  current: { durationMinMin: number; durationMaxMin: number } | null,
  input: { baseDurationMin?: number; durationMinMin?: number; durationMaxMin?: number },
): { durationMinMin: number; durationMaxMin: number; baseDurationMin: number } | null {
  let min = current?.durationMinMin;
  let max = current?.durationMaxMin;
  if (input.durationMinMin === undefined && input.durationMaxMin === undefined && input.baseDurationMin !== undefined) {
    min = input.baseDurationMin;
    max = input.baseDurationMin;
  } else {
    if (input.durationMinMin !== undefined) min = input.durationMinMin;
    if (input.durationMaxMin !== undefined) max = input.durationMaxMin;
    // Alta con solo uno de los dos: el otro toma el mismo valor
    if (min === undefined) min = max;
    if (max === undefined) max = min;
  }
  if (min === undefined || max === undefined) return null;
  if (min <= 0 || min > max) {
    throw new AppError('VALIDATION_ERROR', 422, 'La duración mínima debe ser mayor que 0 y no puede superar la máxima');
  }
  return { durationMinMin: min, durationMaxMin: max, baseDurationMin: max };
}

function effectRecord(e: CatalogEffect): CatalogEffectRecord {
  return {
    id: e.id,
    name: e.name,
    type: e.type,
    price: num(e.price),
    durationMin: e.durationMin,
    active: e.active,
    imageUrl: e.imageUrl,
  };
}

function lengthRecord(l: NailLength): NailLengthRecord {
  return {
    id: l.id,
    code: l.code,
    label: l.label,
    priceModifier: num(l.priceModifier),
    durationModifier: l.durationModifier,
    active: l.active,
  };
}

/** Quita las claves undefined: en un PATCH, "no enviado" no debe pisar el valor guardado. */
function defined<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/**
 * Catálogo en PostgreSQL.
 * - Orden de presentación: sort_order (orden de alta), igual que el Map en memoria.
 * - Servicios y efectos: DELETE = borrado lógico (deleted_at). Los borrados no se listan ni se cotizan,
 *   pero las citas existentes conservan su service_id y el historial sigue mostrando los nombres (RN-14).
 * - Largos: borrado físico (las citas guardan el código; UNIQUE(code) permite recrearlos).
 */
export const catalogRepo = {
  // ── Servicios ──
  async listServices(category?: ServiceCategory, includeInactive = false): Promise<CatalogServiceRecord[]> {
    const rows = await getPrisma().catalogService.findMany({
      where: { deletedAt: null, ...(category ? { category } : {}), ...(includeInactive ? {} : { active: true }) },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map(serviceRecord);
  },
  async findService(id: string): Promise<CatalogServiceRecord | null> {
    if (!isUuid(id)) return null;
    const s = await getPrisma().catalogService.findFirst({ where: { id, deletedAt: null } });
    return s ? serviceRecord(s) : null;
  },
  async createService(input: CreateServiceInput): Promise<CatalogServiceRecord> {
    const durations = resolveDurations(null, input);
    if (!durations) throw new AppError('VALIDATION_ERROR', 422, 'Indica la duración del servicio');
    const s = await getPrisma().catalogService.create({
      data: {
        name: input.name,
        category: input.category,
        description: input.description ?? null,
        imageUrl: input.imageUrl ?? null,
        basePrice: input.basePrice,
        ...durations,
        area: input.area ?? 'HANDS',
        removalPrice: input.removalPrice ?? 0,
        removalDurationMin: input.removalDurationMin ?? 0,
        active: input.active ?? true,
      },
    });
    return serviceRecord(s);
  },
  async updateService(id: string, patch: UpdateServiceInput): Promise<CatalogServiceRecord | null> {
    if (!isUuid(id)) return null;
    const { baseDurationMin, durationMinMin, durationMaxMin, ...rest } = patch;
    const touchesDuration = [baseDurationMin, durationMinMin, durationMaxMin].some((v) => v !== undefined);
    let durations: Partial<ReturnType<typeof resolveDurations>> = {};
    if (touchesDuration) {
      const current = await this.findService(id);
      if (!current) return null;
      durations = resolveDurations(current, { baseDurationMin, durationMinMin, durationMaxMin }) ?? {};
    }
    try {
      // Condición de carrera entre dos ediciones: el CHECK de la BD (0 < mín ≤ máx) es el respaldo
      const { count } = await getPrisma().catalogService.updateMany({
        where: { id, deletedAt: null },
        data: { ...defined(rest), ...durations },
      });
      return count === 0 ? null : this.findService(id);
    } catch (e) {
      if (isCheckViolation(e)) {
        throw new AppError('VALIDATION_ERROR', 422, 'La duración mínima debe ser mayor que 0 y no puede superar la máxima');
      }
      throw e;
    }
  },
  async deleteService(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().catalogService.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return count === 1;
  },

  // ── Efectos ──
  async listEffects(type?: EffectType, includeInactive = false): Promise<CatalogEffectRecord[]> {
    const rows = await getPrisma().catalogEffect.findMany({
      where: { deletedAt: null, ...(type ? { type } : {}), ...(includeInactive ? {} : { active: true }) },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map(effectRecord);
  },
  async findEffect(id: string): Promise<CatalogEffectRecord | null> {
    if (!isUuid(id)) return null;
    const e = await getPrisma().catalogEffect.findFirst({ where: { id, deletedAt: null } });
    return e ? effectRecord(e) : null;
  },
  /** Nombres de efectos para historiales: incluye los borrados (la cita ya los usó). */
  async effectNamesByIds(ids: string[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids.filter(isUuid))];
    if (valid.length === 0) return new Map();
    const rows = await getPrisma().catalogEffect.findMany({ where: { id: { in: valid } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
  async createEffect(input: CreateEffectInput): Promise<CatalogEffectRecord> {
    const e = await getPrisma().catalogEffect.create({
      data: {
        name: input.name,
        type: input.type,
        price: input.price,
        durationMin: input.durationMin,
        active: input.active ?? true,
        imageUrl: input.imageUrl ?? null,
      },
    });
    return effectRecord(e);
  },
  async updateEffect(id: string, patch: UpdateEffectInput): Promise<CatalogEffectRecord | null> {
    if (!isUuid(id)) return null;
    const { count } = await getPrisma().catalogEffect.updateMany({ where: { id, deletedAt: null }, data: defined(patch) });
    return count === 0 ? null : this.findEffect(id);
  },
  async deleteEffect(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().catalogEffect.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return count === 1;
  },

  // ── Largos ──
  async listLengths(includeInactive = false): Promise<NailLengthRecord[]> {
    const rows = await getPrisma().nailLength.findMany({
      where: includeInactive ? {} : { active: true },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map(lengthRecord);
  },
  async findLengthByCode(code: string): Promise<NailLengthRecord | null> {
    if (!['S', 'M', 'L', 'XL'].includes(code)) return null;
    const l = await getPrisma().nailLength.findUnique({ where: { code: code as NailLength['code'] } });
    return l ? lengthRecord(l) : null;
  },
  async findLength(id: string): Promise<NailLengthRecord | null> {
    if (!isUuid(id)) return null;
    const l = await getPrisma().nailLength.findUnique({ where: { id } });
    return l ? lengthRecord(l) : null;
  },
  async createLength(input: CreateLengthInput): Promise<NailLengthRecord> {
    try {
      const l = await getPrisma().nailLength.create({
        data: {
          code: input.code,
          label: input.label,
          priceModifier: input.priceModifier,
          durationModifier: input.durationModifier,
          active: input.active ?? true,
        },
      });
      return lengthRecord(l);
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError('VALIDATION_ERROR', 409, 'Length code already exists');
      throw e;
    }
  },
  async updateLength(id: string, patch: UpdateLengthInput): Promise<NailLengthRecord | null> {
    if (!isUuid(id)) return null;
    try {
      const { count } = await getPrisma().nailLength.updateMany({ where: { id }, data: defined(patch) });
      return count === 0 ? null : this.findLength(id);
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError('VALIDATION_ERROR', 409, 'Length code already exists');
      throw e;
    }
  },
  async deleteLength(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { count } = await getPrisma().nailLength.deleteMany({ where: { id } });
    return count === 1;
  },
};

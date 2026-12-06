import { getPrisma } from '../db/prisma.js';
import { isUniqueViolation, num } from '../db/mappers.js';
import { normalizeStudioConfig, reconcileOpeningHours } from '../domain/studioConfig.js';
import type { Prisma, StudioConfig } from '../generated/prisma/client.js';
import type { StudioConfigRecord } from '../types/index.js';

const SINGLETON_ID = 1;

function toRecord(row: StudioConfig): StudioConfigRecord {
  const { id: _id, updatedAt: _updatedAt, depositAmount, ...rest } = row;
  // normalizeStudioConfig valida y completa listas jsonb y textos por defecto (misma lógica que en memoria)
  return normalizeStudioConfig({ ...(rest as unknown as Partial<StudioConfigRecord>), depositAmount: num(depositAmount) });
}

function toData(cfg: StudioConfigRecord): Prisma.StudioConfigUncheckedCreateInput {
  return {
    id: SINGLETON_ID,
    depositAmount: cfg.depositAmount,
    recipientIdNumber: cfg.recipientIdNumber,
    recipientEmail: cfg.recipientEmail,
    bankName: cfg.bankName,
    accountHolder: cfg.accountHolder,
    accountNumber: cfg.accountNumber,
    accountType: cfg.accountType,
    idNumber: cfg.idNumber,
    instructions: cfg.instructions,
    // JSON.parse(JSON.stringify(...)) quita los undefined de los objetos antes de guardarlos en jsonb
    accounts: JSON.parse(JSON.stringify(cfg.accounts)),
    shifts: JSON.parse(JSON.stringify(cfg.shifts)),
    workingDays: cfg.workingDays,
    blockedDates: cfg.blockedDates,
    blockedSlots: JSON.parse(JSON.stringify(cfg.blockedSlots)),
    openingHours: JSON.parse(JSON.stringify(cfg.openingHours)),
    slotIntervalMin: cfg.slotIntervalMin,
    bufferMin: cfg.bufferMin,
    paymentWindowMin: cfg.paymentWindowMin,
    brandName: cfg.brandName,
    homeWelcomeTitle: cfg.homeWelcomeTitle,
    homeWelcomeSubtitle: cfg.homeWelcomeSubtitle,
    profileDescription: cfg.profileDescription,
    healthNotice: cfg.healthNotice,
    punctualityPolicy: cfg.punctualityPolicy,
    contactInfo: cfg.contactInfo,
    adminWhatsappPhone: cfg.adminWhatsappPhone,
    manicuristWhatsappPhone: cfg.manicuristWhatsappPhone,
    exactAddress: cfg.exactAddress,
    arrivalReference: cfg.arrivalReference,
    mapsUrl: cfg.mapsUrl,
    salonLat: cfg.salonLat,
    salonLng: cfg.salonLng,
  };
}

/**
 * Configuración del estudio: una sola fila (id = 1). Se lee de PostgreSQL en cada petición,
 * sin caché: con varias instancias de la API, un bloqueo de turno se aplica de inmediato en todas.
 */
export const studioConfigRepo = {
  async get(): Promise<StudioConfigRecord> {
    const row = await getPrisma().studioConfig.findUnique({ where: { id: SINGLETON_ID } });
    // Sin fila (BD recién migrada y sin semillas): valores por defecto, sin escribir en una lectura.
    return row ? toRecord(row) : normalizeStudioConfig({});
  },

  /**
   * Mezcla el patch con la configuración vigente y guarda el resultado normalizado.
   * SELECT ... FOR UPDATE: dos administradoras guardando a la vez no se pisan los cambios
   * (cada una mezcla sobre la versión que dejó la otra).
   */
  async update(patch: Partial<StudioConfigRecord>): Promise<StudioConfigRecord> {
    return getPrisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM studio_config WHERE id = ${SINGLETON_ID} FOR UPDATE`;
      const row = await tx.studioConfig.findUnique({ where: { id: SINGLETON_ID } });
      const current = row ? toRecord(row) : normalizeStudioConfig({});
      // Un cambio solo de días (app/web viejas) también actualiza el horario de atención
      const next = normalizeStudioConfig({ ...current, ...reconcileOpeningHours(current, patch) });
      const data = toData(next);
      const saved = await tx.studioConfig.upsert({ where: { id: SINGLETON_ID }, create: data, update: data });
      return toRecord(saved);
    });
  },

  /** Semilla: crea la fila solo si no existe. Devuelve true si la creó. */
  async createIfMissing(initial: Partial<StudioConfigRecord>): Promise<boolean> {
    const db = getPrisma();
    const exists = await db.studioConfig.findUnique({ where: { id: SINGLETON_ID }, select: { id: true } });
    if (exists) return false;
    try {
      await db.studioConfig.create({ data: toData(normalizeStudioConfig(initial)) });
      return true;
    } catch (e) {
      if (isUniqueViolation(e)) return false; // otra instancia la creó al mismo tiempo
      throw e;
    }
  },
};

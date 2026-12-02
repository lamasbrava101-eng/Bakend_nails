import { getPrisma } from '../db/prisma.js';
import { iso, isUuid } from '../db/mappers.js';
import type { ClientTechSheet } from '../generated/prisma/client.js';
import type { TechSheetRecord } from '../types/index.js';

function toRecord(s: ClientTechSheet): TechSheetRecord {
  return {
    id: s.id,
    clientId: s.clientId,
    allergies: s.allergies,
    nailType: s.nailType,
    preferredTones: s.preferredTones,
    photoUrl: s.photoUrl,
    updatedAt: iso(s.updatedAt),
  };
}

export const techSheetsRepo = {
  async findByClient(clientId: string): Promise<TechSheetRecord | null> {
    if (!isUuid(clientId)) return null;
    const s = await getPrisma().clientTechSheet.findUnique({ where: { clientId } });
    return s ? toRecord(s) : null;
  },

  /**
   * Crea o actualiza la ficha. Perfil simplificado (privacidad): solo alergias;
   * nailType/preferredTones/photoUrl se mantienen en null.
   * Devuelve null si la clienta no existe (la API responde 404, RN-01).
   */
  async upsert(clientId: string, patch: Partial<Omit<TechSheetRecord, 'id' | 'clientId' | 'updatedAt'>>): Promise<TechSheetRecord | null> {
    if (!isUuid(clientId)) return null;
    const db = getPrisma();
    const user = await db.user.findUnique({ where: { id: clientId }, select: { id: true, deletedAt: true } });
    if (!user || user.deletedAt) return null;
    const data = {
      ...(patch.allergies !== undefined ? { allergies: patch.allergies ?? null } : {}),
      nailType: null,
      preferredTones: null,
      photoUrl: null,
    };
    const s = await db.clientTechSheet.upsert({
      where: { clientId },
      create: { clientId, ...data },
      update: data,
    });
    return toRecord(s);
  },
};

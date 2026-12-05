import { AppError } from '../utils/errors.js';
import { catalogRepo } from '../repositories/catalog.repo.js';
import type { AppointmentItemRecord, CatalogServiceRecord, NailLengthCode } from '../types/index.js';

/**
 * Cotizador.
 * Regla de duración (carrito): SOLO los servicios suman tiempo (rango mínimo–máximo de cada servicio).
 * El largo de uña, los efectos y el retiro solo suman PRECIO; sus minutos guardados en la BD se ignoran
 * (se conservan las columnas por compatibilidad).
 */

export interface QuoteItemInput {
  serviceId: string;
  length?: string | null;
  effectIds?: string[];
  includeRemoval?: boolean;
}

export interface PriceBreakdown {
  base: number;
  length: number;
  effects: number;
  removal: number;
}

export interface QuotedItem extends AppointmentItemRecord {
  breakdown: PriceBreakdown;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cotiza un servicio. `lengthRequired`: en el formato de un solo servicio el largo siempre viene (M1);
 * en el carrito es obligatorio solo para manos y se ignora en pies.
 */
async function quoteItem(input: QuoteItemInput): Promise<{ service: CatalogServiceRecord; item: QuotedItem }> {
  const service = await catalogRepo.findService(input.serviceId);
  if (!service || !service.active) {
    throw new AppError('NOT_FOUND', 404, 'Service not found');
  }

  let lengthCode: NailLengthCode | null = null;
  let lengthPrice = 0;
  if (service.area === 'HANDS') {
    if (!input.length) {
      throw new AppError('VALIDATION_ERROR', 422, `Elige el largo de uña para "${service.name}".`);
    }
    const length = await catalogRepo.findLengthByCode(input.length);
    if (!length || !length.active) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid nail length');
    }
    lengthCode = length.code;
    lengthPrice = length.priceModifier;
  }

  const effectIds = [...new Set(input.effectIds ?? [])];
  let effectsPrice = 0;
  for (const id of effectIds) {
    const eff = await catalogRepo.findEffect(id);
    if (!eff || !eff.active) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid effect id');
    }
    effectsPrice += eff.price;
  }

  let removalPrice = 0;
  if (input.includeRemoval) {
    // Retiro propio del servicio si está configurado; si no, el del efecto de tipo REMOVAL (misma regla que M1)
    if ((service.removalPrice ?? 0) > 0 || (service.removalDurationMin ?? 0) > 0) {
      removalPrice = service.removalPrice;
    } else {
      const removal =
        (await catalogRepo.listEffects('REMOVAL', false))[0] ?? (await catalogRepo.listEffects('REMOVAL', true))[0];
      if (removal) removalPrice = removal.price;
    }
  }

  const breakdown: PriceBreakdown = {
    base: service.basePrice,
    length: lengthPrice,
    effects: round2(effectsPrice),
    removal: removalPrice,
  };
  return {
    service,
    item: {
      serviceId: service.id,
      serviceName: service.name,
      area: service.area,
      length: lengthCode,
      effectIds,
      includeRemoval: Boolean(input.includeRemoval),
      price: round2(breakdown.base + breakdown.length + breakdown.effects + breakdown.removal),
      durationMinMin: service.durationMinMin,
      durationMaxMin: service.durationMaxMin,
      breakdown,
    },
  };
}

export interface CartQuote {
  items: QuotedItem[];
  priceTotal: number;
  durationMinMin: number;
  durationMaxMin: number;
  /** = durationMaxMin (compatibilidad con clientes que leen una sola duración). */
  durationMin: number;
}

export const catalogService = {
  /** Formato de un solo servicio (M1). `durationMin` = duración máxima del servicio. */
  async quote(input: { serviceId: string; length: string; effectIds: string[]; includeRemoval: boolean }) {
    const { item } = await quoteItem(input);
    return {
      priceTotal: item.price,
      durationMin: item.durationMaxMin,
      durationMinMin: item.durationMinMin,
      durationMaxMin: item.durationMaxMin,
      breakdown: item.breakdown,
    };
  },

  /** Carrito: 1 a 3 servicios distintos. Duración = suma de mínimos y suma de máximos. */
  async quoteCart(items: QuoteItemInput[]): Promise<CartQuote> {
    const ids = items.map((i) => i.serviceId);
    if (new Set(ids).size !== ids.length) {
      throw new AppError('VALIDATION_ERROR', 422, 'No puedes repetir el mismo servicio en una cita.');
    }
    const quoted: QuotedItem[] = [];
    for (const input of items) quoted.push((await quoteItem(input)).item);
    const durationMinMin = quoted.reduce((s, i) => s + i.durationMinMin, 0);
    const durationMaxMin = quoted.reduce((s, i) => s + i.durationMaxMin, 0);
    return {
      items: quoted,
      priceTotal: round2(quoted.reduce((s, i) => s + i.price, 0)),
      durationMinMin,
      durationMaxMin,
      durationMin: durationMaxMin,
    };
  },
};

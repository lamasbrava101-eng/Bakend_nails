export type ServiceCategory = 'ACRYLIC' | 'SOFT_GEL' | 'SEMI_PERMANENT' | 'NAIL_ART';
export type EffectType = 'EFFECT' | 'REMOVAL';
export type NailLengthCode = 'S' | 'M' | 'L' | 'XL';
export type ServiceArea = 'HANDS' | 'FEET';

export interface CatalogService {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string | null;
  imageUrl: string | null;
  basePrice: number;
  baseDurationMin: number;
  /** Manos o pies. Las APIs viejas no lo envían: se asume manos. */
  area?: ServiceArea;
  /** Rango de duración: solo los servicios suman tiempo (largo, efectos y retiro solo suman precio). */
  durationMinMin?: number;
  durationMaxMin?: number;
  removalPrice?: number;
  removalDurationMin?: number;
  active: boolean;
}

export interface CatalogEffect {
  id: string;
  name: string;
  type: EffectType;
  price: number;
  durationMin: number;
  active: boolean;
  imageUrl: string | null;
}

export interface NailLength {
  id: string;
  code: NailLengthCode;
  label: string;
  priceModifier: number;
  durationModifier: number;
  active: boolean;
}

export interface QuoteBreakdown {
  base: number;
  length: number;
  effects: number;
  removal: number;
}

export interface QuoteResult {
  priceTotal: number;
  durationMin: number;
  durationMinMin?: number;
  durationMaxMin?: number;
  breakdown: QuoteBreakdown;
}

export interface CartItemInput {
  serviceId: string;
  length?: NailLengthCode;
  effectIds: string[];
  includeRemoval: boolean;
}

export interface CartQuoteItem {
  serviceId: string;
  serviceName: string;
  area: ServiceArea;
  length: NailLengthCode | null;
  effectIds: string[];
  includeRemoval: boolean;
  price: number;
  durationMinMin: number;
  durationMaxMin: number;
  breakdown: QuoteBreakdown;
}

export interface CartQuoteResult {
  items: CartQuoteItem[];
  priceTotal: number;
  durationMinMin: number;
  durationMaxMin: number;
  durationMin: number;
}

export const AREA_LABELS: Record<ServiceArea, string> = { HANDS: 'Manos', FEET: 'Pies' };

/** Duración de un servicio con respaldo para APIs que aún no envían el rango. */
export function serviceDurations(s: CatalogService): { min: number; max: number } {
  const max = s.durationMaxMin ?? s.baseDurationMin;
  return { min: s.durationMinMin ?? max, max };
}

export const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  ACRYLIC: 'Acrílicas',
  SOFT_GEL: 'Soft Gel',
  SEMI_PERMANENT: 'Semi-permanente',
  NAIL_ART: 'Nail Art',
};

export const LENGTH_LABELS: Record<NailLengthCode, string> = {
  S: 'Corto (S)',
  M: 'Mediano (M)',
  L: 'Largo (L)',
  XL: 'Extra Largo (XL)',
};

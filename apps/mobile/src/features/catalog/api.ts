import { apiGet, apiPost, apiPut } from '@/api/client';
import type {
  CatalogEffect,
  CatalogService,
  CartItemInput,
  CartQuoteResult,
  NailLength,
  QuoteResult,
  ServiceArea,
  ServiceCategory,
  EffectType,
} from './types';

export interface QuotePayload {
  serviceId: string;
  length: 'S' | 'M' | 'L' | 'XL';
  effectIds: string[];
  includeRemoval: boolean;
}

export interface CreateServicePayload {
  name: string;
  category: ServiceCategory;
  description?: string | null;
  imageUrl?: string | null;
  basePrice: number;
  /** Compatibilidad: con el rango basta durationMinMin/durationMaxMin. */
  baseDurationMin?: number;
  removalPrice?: number;
  removalDurationMin?: number;
  active?: boolean;
  area?: ServiceArea;
  durationMinMin?: number;
  durationMaxMin?: number;
}

export interface CreateEffectPayload {
  name: string;
  type: EffectType;
  price: number;
  durationMin: number;
  active?: boolean;
  imageUrl?: string | null;
}

export interface UpdateServicePayload {
  name?: string;
  category?: ServiceCategory;
  description?: string | null;
  imageUrl?: string | null;
  basePrice?: number;
  baseDurationMin?: number;
  removalPrice?: number;
  removalDurationMin?: number;
  active?: boolean;
  area?: ServiceArea;
  durationMinMin?: number;
  durationMaxMin?: number;
}

export async function getServices(options?: { includeInactive?: boolean }): Promise<CatalogService[]> {
  const q = options?.includeInactive ? '?includeInactive=1' : '';
  return apiGet<CatalogService[]>(`/catalog/services${q}`);
}

export async function updateService(id: string, payload: UpdateServicePayload): Promise<CatalogService> {
  return apiPut<CatalogService>(`/catalog/services/${id}`, payload);
}

export async function getEffects(): Promise<CatalogEffect[]> {
  return apiGet<CatalogEffect[]>('/catalog/effects');
}

export async function getLengths(): Promise<NailLength[]> {
  return apiGet<NailLength[]>('/catalog/lengths');
}

export async function quote(payload: QuotePayload): Promise<QuoteResult> {
  return apiPost<QuoteResult>('/quote', payload);
}

/** Cotiza un carrito de 1 a 3 servicios (precio total y rango de duración). */
export async function quoteCart(items: CartItemInput[]): Promise<CartQuoteResult> {
  return apiPost<CartQuoteResult>('/quote', { items });
}

export async function createService(payload: CreateServicePayload): Promise<CatalogService> {
  return apiPost<CatalogService>('/catalog/services', payload);
}

export interface UpdateEffectPayload {
  name?: string;
  price?: number;
  durationMin?: number;
  active?: boolean;
  imageUrl?: string | null;
}

export interface UpdateLengthPayload {
  label?: string;
  priceModifier?: number;
  durationModifier?: number;
  active?: boolean;
}

/** Gestión (ADMIN): incluye los efectos desactivados. */
export async function getAllEffects(): Promise<CatalogEffect[]> {
  return apiGet<CatalogEffect[]>('/catalog/effects?includeInactive=1');
}

/** Gestión (ADMIN): incluye los largos desactivados. */
export async function getAllLengths(): Promise<NailLength[]> {
  return apiGet<NailLength[]>('/catalog/lengths?includeInactive=1');
}

export async function updateEffect(id: string, payload: UpdateEffectPayload): Promise<CatalogEffect> {
  return apiPut<CatalogEffect>(`/catalog/effects/${id}`, payload);
}

export async function updateLength(id: string, payload: UpdateLengthPayload): Promise<NailLength> {
  return apiPut<NailLength>(`/catalog/lengths/${id}`, payload);
}

export async function createEffect(payload: CreateEffectPayload): Promise<CatalogEffect> {
  return apiPost<CatalogEffect>('/catalog/effects', payload);
}

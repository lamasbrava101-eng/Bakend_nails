import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { NailLengthCode, ServiceArea } from '@/features/catalog/types';

/** Máximo de servicios por cita (igual que la API: MAX_CART_ITEMS). */
export const MAX_CART_ITEMS = 3;

export interface CartItem {
  serviceId: string;
  serviceName: string;
  area: ServiceArea;
  imageUrl: string | null;
  /** Solo manos; en pies no se envía. */
  length?: NailLengthCode;
  effectIds: string[];
  includeRemoval: boolean;
  /** Precio y duración cotizados al agregarlo (el total final lo recalcula la API). */
  price: number;
  durationMinMin: number;
  durationMaxMin: number;
  /** Fase 4.5: fotos del diseño ya comprimidas (archivos locales) y nota para la manicurista. Se suben al crear la cita. */
  designPhotos: { key: string; uri: string }[];
  designNote: string;
  /** Fase 4.6: "igual a la foto" o "con cambios" (solo cuenta si hay fotos). */
  designPreference: 'AS_PHOTO' | 'WITH_CHANGES' | null;
}

export type AddResult = 'added' | 'updated' | 'full';

interface CartState {
  items: CartItem[];
  count: number;
  /** Agrega un servicio; si ya está, reemplaza sus opciones (no se repite un servicio en la misma cita). */
  add: (item: CartItem) => AddResult;
  remove: (serviceId: string) => void;
  clear: () => void;
  has: (serviceId: string) => boolean;
  get: (serviceId: string) => CartItem | undefined;
}

const CartContext = createContext<CartState | null>(null);

/**
 * Carrito en memoria de la clienta. Vive en el layout de (client): se vacía al cerrar sesión o la app,
 * y al crear la cita. No guarda nada en el dispositivo.
 */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);

  const add = useCallback(
    (item: CartItem): AddResult => {
      if (items.some((i) => i.serviceId === item.serviceId)) {
        setItems((prev) => prev.map((i) => (i.serviceId === item.serviceId ? item : i)));
        return 'updated';
      }
      if (items.length >= MAX_CART_ITEMS) return 'full';
      setItems((prev) => [...prev, item]);
      return 'added';
    },
    [items],
  );

  const remove = useCallback((serviceId: string) => {
    setItems((prev) => prev.filter((i) => i.serviceId !== serviceId));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<CartState>(
    () => ({
      items,
      count: items.length,
      add,
      remove,
      clear,
      has: (id) => items.some((i) => i.serviceId === id),
      get: (id) => items.find((i) => i.serviceId === id),
    }),
    [items, add, remove, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de CartProvider');
  return ctx;
}

/** Cuerpo de `items` para /quote y POST /appointments. */
export function toCartPayload(items: CartItem[]) {
  return items.map((i) => ({
    serviceId: i.serviceId,
    ...(i.area === 'HANDS' && i.length ? { length: i.length } : {}),
    effectIds: i.effectIds,
    includeRemoval: i.includeRemoval,
  }));
}

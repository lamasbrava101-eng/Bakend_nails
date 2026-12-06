import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { quoteCart } from '@/features/catalog/api';
import { toCartPayload, useCart } from './CartContext';

/** Cotización del carrito completo (precio total y rango de duración). Carrito y Horario comparten la caché. */
export function useCartQuote() {
  const cart = useCart();
  const payload = useMemo(() => toCartPayload(cart.items), [cart.items]);
  return useQuery({
    queryKey: ['quote-cart', payload],
    queryFn: () => quoteCart(payload),
    enabled: payload.length > 0,
    staleTime: 60_000,
  });
}

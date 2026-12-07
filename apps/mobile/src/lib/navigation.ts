import { useCallback } from 'react';
import { BackHandler } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

export type ClientTab = 'index' | 'catalog' | 'appointments' | 'profile';

/**
 * Vuelve a una pestaña de la clienta cerrando las pantallas apiladas encima (servicio, carrito, pago…).
 * Con `router.replace` se apilaba otra copia de las pestañas y el "atrás" regresaba a la copia vieja
 * (por ejemplo, al catálogo); así siempre queda una sola.
 */
export function goToClientTab(tab: ClientTab, params?: Record<string, string>): void {
  if (router.canDismiss()) router.dismissAll();
  const pathname = tab === 'index' ? '/(client)/(tabs)' : `/(client)/(tabs)/${tab}`;
  router.navigate({ pathname, params } as never);
}

/** Después de crear la cita, "atrás" lleva a Mis citas (no al horario: evita reservar dos veces). */
export function goToMyAppointments(): void {
  goToClientTab('appointments');
}

/** Reemplaza el botón atrás físico de Android mientras la pantalla está enfocada. */
export function useAndroidBack(onBack: () => void): void {
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => sub.remove();
    }, [onBack]),
  );
}

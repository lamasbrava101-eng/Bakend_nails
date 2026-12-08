import React from 'react';
import { Stack } from 'expo-router';
import { CartProvider } from '@/features/cart/CartContext';
import { DesignUploadProvider } from '@/features/design/DesignUploadContext';
import { ClientNoticesProvider } from '@/features/notifications/ClientNotices';
import { HeaderBack } from '@/components/ui/HeaderBack';
import { goToMyAppointments } from '@/lib/navigation';
import { colors, headerTitleStyle } from '@/theme/theme';

export default function ClientLayout() {
  return (
    // Fase 4.7: avisos de la cita (en la app y push fuera de Expo Go)
    <ClientNoticesProvider>
      <CartProvider>
        {/* Subidas de diseños en segundo plano: siguen al pasar de "Pagar anticipo" a "Reserva lista". */}
        <DesignUploadProvider>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.background },
              headerTintColor: colors.cacao,
              headerTitleStyle,
              headerTitleAlign: 'center',
              contentStyle: { backgroundColor: colors.background },
              headerShadowVisible: false,
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            {/* Flujo anterior de un servicio (se conserva; el catálogo ya no enlaza aquí). */}
            <Stack.Screen name="booking" options={{ title: 'Reservar cita' }} />
            <Stack.Screen name="service/[id]" options={{ title: 'Servicio' }} />
            <Stack.Screen name="cart" options={{ title: 'Tu carrito' }} />
            <Stack.Screen name="schedule" options={{ title: 'Elige tu horario' }} />
            {/* La cita ya existe: "atrás" lleva a Mis citas (no al horario, para no reservar dos veces). */}
            <Stack.Screen
              name="payment/[id]"
              options={{
                title: 'Pagar anticipo',
                headerBackVisible: false,
                gestureEnabled: false,
                headerLeft: () => <HeaderBack label="Mis citas" onPress={goToMyAppointments} />,
              }}
            />
            <Stack.Screen
              name="booking-success/[id]"
              options={{
                title: 'Reserva lista',
                headerBackVisible: false,
                gestureEnabled: false,
                headerLeft: () => <HeaderBack label="Mis citas" onPress={goToMyAppointments} />,
              }}
            />
          </Stack>
        </DesignUploadProvider>
      </CartProvider>
    </ClientNoticesProvider>
  );
}

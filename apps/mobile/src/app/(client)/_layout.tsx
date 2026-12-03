import React from 'react';
import { Stack } from 'expo-router';
import { colors } from '@/theme/theme';

export default function ClientLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.cacao,
        headerTitleStyle: { fontFamily: 'CormorantGaramond_700Bold', fontSize: 22 },
        contentStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="booking" options={{ title: 'Reservar cita' }} />
    </Stack>
  );
}

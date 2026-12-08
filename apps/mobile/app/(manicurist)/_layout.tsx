import React from 'react';
import { router, Stack } from 'expo-router';
import { HeaderBack } from '@/components/ui/HeaderBack';
import { colors } from '@/theme/theme';

/** Vuelve al calendario de la agenda (si no hay historial, lo abre). */
function backToCalendar() {
  if (router.canGoBack()) router.back();
  else router.replace('/(manicurist)/(tabs)');
}

export default function ManicuristLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="day/[date]"
        options={{
          headerShown: true,
          title: 'Agenda del día',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.cacao,
          headerTitleStyle: { fontFamily: 'CormorantGaramond_700Bold', fontSize: 22 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
          headerBackVisible: false,
          headerLeft: () => <HeaderBack label="Calendario" onPress={backToCalendar} />,
        }}
      />
    </Stack>
  );
}
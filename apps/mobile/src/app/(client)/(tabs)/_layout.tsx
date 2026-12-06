import React from 'react';
import { Tabs } from 'expo-router';
import { Text, View } from 'react-native';
import { ClientNoticeBanner, useClientNotices } from '@/features/notifications/ClientNotices';
import { colors, typography } from '@/theme/theme';

function TabIcon({ symbol, focused }: { symbol: string; focused: boolean }) {
  return (
    <View
      style={{
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? colors.nude : 'transparent',
        borderWidth: focused ? 1 : 0,
        borderColor: colors.gold,
      }}
    >
      <Text
        style={{
          fontSize: 14,
          color: focused ? colors.gold : colors.textSoft,
          fontFamily: typography.fontFamily.sansBold,
        }}
      >
        {symbol}
      </Text>
    </View>
  );
}

function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text
      style={{
        fontFamily: focused ? typography.fontFamily.sansBold : typography.fontFamily.sansMedium,
        fontSize: 12,
        color: focused ? colors.gold : colors.textSoft,
      }}
    >
      {label}
    </Text>
  );
}

export default function ClientTabsLayout() {
  const { unseenCount } = useClientNotices();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.cacao,
          headerTitleStyle: { fontFamily: 'CormorantGaramond_700Bold', fontSize: 22 },
          headerShadowVisible: false,
          tabBarStyle: {
            backgroundColor: colors.pearl,
            borderTopColor: colors.borderGoldSoft,
            height: 68,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarActiveTintColor: colors.gold,
          tabBarInactiveTintColor: colors.textSoft,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Inicio',
            tabBarIcon: ({ focused }) => <TabIcon symbol="⌂" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Inicio" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="catalog"
          options={{
            title: 'Catálogo',
            tabBarIcon: ({ focused }) => <TabIcon symbol="✦" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Catálogo" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="appointments"
          options={{
            title: 'Mis citas',
            tabBarIcon: ({ focused }) => <TabIcon symbol="◷" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Citas" focused={focused} />,
            // Fase 4.7: puntito cuando hay un aviso sin ver
            tabBarBadge: unseenCount > 0 ? '' : undefined,
            tabBarBadgeStyle: { backgroundColor: colors.gold, minWidth: 10, maxHeight: 10, borderRadius: 5, top: 2 },
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Perfil',
            tabBarIcon: ({ focused }) => <TabIcon symbol="☺" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Perfil" focused={focused} />,
          }}
        />
      </Tabs>
      {/* Aviso flotante: cita confirmada o comprobante rechazado */}
      <ClientNoticeBanner />
    </View>
  );
}

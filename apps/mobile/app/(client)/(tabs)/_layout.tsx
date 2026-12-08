import React from 'react';
import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { ClientNoticeBanner, useClientNotices } from '@/features/notifications/ClientNotices';
import { TabIcon, TabLabel, useTabBarStyle } from '@/components/navigation/tabBar';
import { colors, headerTitleStyle } from '@/theme/theme';

export default function ClientTabsLayout() {
  const { unseenCount } = useClientNotices();
  const tabBarOptions = useTabBarStyle();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.cacao,
          headerTitleStyle,
          headerTitleAlign: 'center',
          headerShadowVisible: false,
          ...tabBarOptions,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Inicio',
            tabBarIcon: ({ focused }) => <TabIcon name="house" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Inicio" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="catalog"
          options={{
            title: 'Catálogo',
            tabBarIcon: ({ focused }) => <TabIcon name="search" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Catálogo" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="appointments"
          options={{
            title: 'Mis citas',
            tabBarIcon: ({ focused }) => <TabIcon name="calendar" focused={focused} />,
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
            tabBarIcon: ({ focused }) => <TabIcon name="user" focused={focused} />,
            tabBarLabel: ({ focused }) => <TabLabel label="Perfil" focused={focused} />,
          }}
        />
      </Tabs>
      {/* Aviso flotante: cita confirmada o comprobante rechazado */}
      <ClientNoticeBanner />
    </View>
  );
}

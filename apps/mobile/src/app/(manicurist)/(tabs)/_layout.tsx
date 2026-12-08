import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';
import { TabIcon, TabLabel, useTabBarStyle } from '@/components/navigation/tabBar';
import { colors, headerTitleStyle } from '@/theme/theme';

export default function ManicuristTabsLayout() {
  const { user, loading } = useAuth();
  const role = String(user?.role ?? '').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const tabBarOptions = useTabBarStyle();

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.gold} />
      </View>
    );
  }

  return (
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
          title: 'Agenda',
          tabBarIcon: ({ focused }) => <TabIcon name="calendar" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Agenda" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="clients"
        options={{
          title: 'Clientas',
          tabBarIcon: ({ focused }) => <TabIcon name="users" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Clientas" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="manage-catalog"
        options={{
          title: 'Gestión',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon name="settings" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Gestión" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Finanzas',
          // Finanzas (antes Resumen): solo la administradora
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon name="wallet" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Finanzas" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Mi cuenta',
          // Administradora y Manicurista: datos de la cuenta y cerrar sesión
          tabBarIcon: ({ focused }) => <TabIcon name="user" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Mi cuenta" focused={focused} />,
        }}
      />
    </Tabs>
  );
}

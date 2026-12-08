import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';
import { GoldIcon, type IconName } from '@/components/icons/GoldIcon';
import { colors, typography } from '@/theme/theme';

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return (
    <View
      style={{
        width: 40,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? colors.nude : 'transparent',
      }}
    >
      {/* Íconos de línea dibujados con Skia: dorado con brillo si está activa, rosado suave si no. */}
      <GoldIcon name={name} size={24} tone={focused ? 'gold' : 'soft'} />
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

export default function ManicuristTabsLayout() {
  const { user, loading } = useAuth();
  const role = String(user?.role ?? '').toUpperCase();
  const isAdmin = role === 'ADMIN';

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

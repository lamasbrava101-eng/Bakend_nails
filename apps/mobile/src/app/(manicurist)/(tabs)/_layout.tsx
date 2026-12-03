import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';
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
          tabBarIcon: ({ focused }) => <TabIcon symbol="☰" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Agenda" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="clients"
        options={{
          title: 'Clientas',
          tabBarIcon: ({ focused }) => <TabIcon symbol="◉" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Clientas" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="manage-catalog"
        options={{
          title: 'Gestión',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon symbol="✎" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Gestión" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Resumen',
          // P6: solo la administradora ve el resumen de ingresos
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon symbol="$" focused={focused} />,
          tabBarLabel: ({ focused }) => <TabLabel label="Resumen" focused={focused} />,
        }}
      />
    </Tabs>
  );
}

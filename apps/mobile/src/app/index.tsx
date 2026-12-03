import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, type Href } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';
import { colors } from '@/theme/theme';

export default function IndexGate() {
  const { loading, isAuthenticated, user } = useAuth();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.gold} />
      </View>
    );
  }

  if (!isAuthenticated || !user) {
    return <Redirect href="/(auth)/login" />;
  }

  if (user.role === 'MANICURIST' || user.role === 'ADMIN') {
    return <Redirect href={'/(manicurist)/(tabs)' as Href} />;
  }

  return <Redirect href={'/(client)/(tabs)' as Href} />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});

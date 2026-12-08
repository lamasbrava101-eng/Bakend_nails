import React from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { useAuth } from '@/auth/AuthContext';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const ROLE_LABEL: Record<string, string> = { ADMIN: 'Administradora', MANICURIST: 'Manicurista' };

/** Pestaña «Mi cuenta» del personal (Administradora y Manicurista): datos de la cuenta y cerrar sesión. */
export function AccountScreen() {
  const { user, signOut } = useAuth();
  const role = String(user?.role ?? '').toUpperCase();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Sin nombre';

  // Mismo aviso y mismo flujo que la clienta en Perfil
  const onLogout = () => {
    Alert.alert('Cerrar sesión', '¿Deseas salir de tu cuenta?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  return (
    <Screen>
      <View style={styles.card}>
        <View style={styles.avatar}>
          <GoldIcon name="user" size={34} />
        </View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.email} selectable>
          {user?.email ?? ''}
        </Text>
        <View style={styles.roleBadge}>
          <Text style={styles.roleText}>{ROLE_LABEL[role] ?? 'Personal del estudio'}</Text>
        </View>
      </View>

      <Button title="Cerrar sesión" variant="secondary" icon="logout" onPress={onLogout} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.pearl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    ...shadow.soft,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  name: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, color: colors.cacao, textAlign: 'center' },
  email: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.md, color: colors.text, textAlign: 'center' },
  roleBadge: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
  },
  roleText: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao, textAlign: 'center' },
});

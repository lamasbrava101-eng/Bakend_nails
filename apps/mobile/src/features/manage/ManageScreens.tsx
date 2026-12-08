import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { useAuth } from '@/auth/AuthContext';
import { colors, radius, shadow, spacing, typography, centerText } from '@/theme/theme';
import { MANAGE_SECTIONS, findManageSection } from './sections';

/** Gestión es solo para la Administradora (igual que antes). */
function AdminGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <Screen scroll={false}>
        <View style={styles.accessStateBox}>
          <ActivityIndicator size="large" color={colors.gold} />
          <Text style={styles.helperText}>Verificando acceso…</Text>
        </View>
      </Screen>
    );
  }
  if (String(user?.role ?? '').toUpperCase() !== 'ADMIN') {
    return (
      <Screen>
        <View style={styles.accessDeniedCard}>
          <Text style={styles.accessDeniedTitle}>Acceso exclusivo para Administración</Text>
          <Text style={styles.helperText}>
            Esta sección está reservada para la administración del estudio. No tienes permisos para editar configuración, cuentas, turnos, textos ni catálogo.
          </Text>
        </View>
      </Screen>
    );
  }
  return <>{children}</>;
}

/** Pestaña Gestión: menú de tarjetas; cada una abre su propia pantalla. */
export function ManageMenuScreen() {
  return (
    <AdminGate>
      <Screen>
        <View style={styles.hero}>
          <Text style={[styles.eyebrow, centerText]}>Nb_nails · Gestión</Text>
          <Text style={[styles.title, centerText]}>Catálogo y configuración</Text>
          <Text style={[styles.text, centerText]}>Elige qué quieres revisar o cambiar.</Text>
        </View>
        <View style={{ gap: spacing.md }}>
          {MANAGE_SECTIONS.map((s) => (
            <Pressable
              key={s.key}
              accessibilityRole="button"
              accessibilityLabel={s.title}
              accessibilityHint={s.description}
              onPress={() => router.push({ pathname: '/(manicurist)/manage/[section]', params: { section: s.key } })}
              style={({ pressed }) => [styles.menuCard, pressed && styles.pressed]}
            >
              <View style={styles.iconWrap}>
                <GoldIcon name={s.icon} size={26} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.menuTitle}>{s.title}</Text>
                <Text style={styles.menuDescription}>{s.description}</Text>
              </View>
              <GoldIcon name="forward" size={20} tone="soft" />
            </Pressable>
          ))}
        </View>
      </Screen>
    </AdminGate>
  );
}

/** Pantalla de una sección de Gestión ((manicurist)/manage/[section]). */
export function ManageSectionScreen({ sectionKey }: { sectionKey: string | undefined }) {
  const section = findManageSection(sectionKey);
  return (
    <AdminGate>
      <Stack.Screen options={{ title: section?.title ?? 'Gestión' }} />
      <Screen>
        {section ? (
          <section.Component />
        ) : (
          <View style={styles.accessDeniedCard}>
            <Text style={styles.accessDeniedTitle}>Sección no encontrada</Text>
            <Text style={styles.helperText}>Vuelve a Gestión y elige una de las tarjetas.</Text>
          </View>
        )}
      </Screen>
    </AdminGate>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  eyebrow: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.textMuted },
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, color: colors.cacao, marginTop: 2 },
  text: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, marginTop: 6, lineHeight: typography.lineHeight.sm },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 84,
    padding: spacing.lg,
    backgroundColor: colors.pearl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    ...shadow.soft,
  },
  pressed: { opacity: 0.7 },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  menuDescription: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: typography.lineHeight.sm },
  helperText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: typography.lineHeight.sm },
  accessStateBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  accessDeniedCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  accessDeniedTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.lg, color: colors.cacao },
});

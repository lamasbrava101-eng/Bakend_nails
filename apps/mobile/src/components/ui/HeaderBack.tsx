import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { colors, typography } from '@/theme/theme';

/** Flecha "atrás" del encabezado para pantallas cuyo atrás no es la pantalla anterior (pago, reserva lista). */
export function HeaderBack({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={`Volver a ${label}`}
      style={({ pressed }) => [styles.btn, pressed && { opacity: 0.6 }]}
    >
      <GoldIcon name="back" size={22} tone="plain" color={colors.cacao} />
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 12 },
  label: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
});

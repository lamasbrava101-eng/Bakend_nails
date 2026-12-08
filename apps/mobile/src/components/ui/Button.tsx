import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { GoldIcon, type IconName } from '@/components/icons/GoldIcon';
import { colors, radius, spacing, typography } from '@/theme/theme';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Ícono de Skia a la izquierda del texto: dorado en botones claros, blanco en los de color. */
  icon?: IconName;
};

export function Button({ title, onPress, variant = 'primary', loading, disabled, style, icon }: Props) {
  const onColor = variant === 'primary' || variant === 'danger';
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'secondary' || variant === 'ghost' ? colors.cacao : '#FFFFFF'} />
      ) : icon ? (
        <View style={styles.row}>
          <GoldIcon name={icon} size={18} tone={onColor ? 'plain' : 'gold'} color="#FFFFFF" />
          <Text style={[styles.text, styles.textInRow, styles[`${variant}Text` as const]]}>{title}</Text>
        </View>
      ) : (
        <Text style={[styles.text, styles[`${variant}Text` as const]]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderWidth: 1,
  },
  primary: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  secondary: {
    backgroundColor: colors.nude,
    borderColor: colors.gold,
  },
  danger: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  ghost: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: '100%' },
  // Sin numberOfLines ni ancho fijo: con letra grande del sistema el texto baja de línea y el botón crece
  text: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.sm,
    textAlign: 'center',
    maxWidth: '100%',
  },
  textInRow: {
    flexShrink: 1,
  },
  primaryText: {
    color: '#FFFFFF',
  },
  secondaryText: {
    color: colors.cacao,
  },
  dangerText: {
    color: '#FFFFFF',
  },
  ghostText: {
    color: colors.gold,
  },
  pressed: {
    opacity: 0.9,
  },
  disabled: {
    opacity: 0.6,
  },
});

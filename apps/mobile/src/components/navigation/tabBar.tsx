/**
 * Barra de pestañas común (clienta y personal).
 *
 * - Sin alto fijo: el alto se calcula con el tamaño de letra del sistema (fontScale) y suma el espacio inferior
 *   de Android/iOS (safe area: barra de gestos o botones de navegación), para que nunca quede tapada.
 * - Las etiquetas se agrandan con la letra del sistema hasta 1,25 veces (más no cabe en 5 pestañas).
 *   Las de dos palabras («Mi cuenta», «Mis citas») pueden bajar a una segunda línea. Si una palabra sola no
 *   cabe en un celular angosto, se achica un poco en lugar de cortarse.
 */
import React from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoldIcon, type IconName } from '@/components/icons/GoldIcon';
import { colors, spacing, typography } from '@/theme/theme';

const LABEL_MAX_SCALE = 1.25;
const ICON_BOX = 32;

export function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return (
    <View
      style={{
        width: 40,
        height: ICON_BOX,
        borderRadius: ICON_BOX / 2,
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

export function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  const multiWord = label.includes(' ');
  return (
    <Text
      maxFontSizeMultiplier={LABEL_MAX_SCALE}
      numberOfLines={multiWord ? 2 : 1}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      style={{
        fontFamily: focused ? typography.fontFamily.sansBold : typography.fontFamily.sansMedium,
        fontSize: typography.size.xs,
        lineHeight: typography.lineHeight.xs,
        color: focused ? colors.gold : colors.textSoft,
        textAlign: 'center',
        marginTop: 2,
      }}
    >
      {label}
    </Text>
  );
}

/** Estilo de la barra: alto según la letra del sistema + espacio inferior seguro. */
export function useTabBarStyle() {
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const labelScale = Math.min(Math.max(fontScale, 1), LABEL_MAX_SCALE);
  // Con la letra agrandada, las etiquetas de dos palabras pueden usar dos líneas
  const labelLines = fontScale > 1.15 ? 2 : 1;
  const labelHeight = Math.ceil(labelLines * typography.lineHeight.xs * labelScale) + 2;
  const paddingTop = spacing.sm;
  const paddingBottom = spacing.sm + insets.bottom;
  return {
    tabBarStyle: {
      backgroundColor: colors.pearl,
      borderTopColor: colors.borderGoldSoft,
      height: paddingTop + ICON_BOX + labelHeight + paddingBottom,
      paddingTop,
      paddingBottom,
    },
    tabBarItemStyle: { paddingHorizontal: 2 },
    tabBarLabelPosition: 'below-icon' as const,
    tabBarActiveTintColor: colors.gold,
    tabBarInactiveTintColor: colors.textSoft,
  };
}

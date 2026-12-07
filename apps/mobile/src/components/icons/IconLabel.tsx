import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { GoldIcon, type IconName, type IconTone } from './GoldIcon';

type Props = {
  icon: IconName;
  children: React.ReactNode;
  size?: number;
  tone?: IconTone;
  color?: string;
  textStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
  numberOfLines?: number;
};

/** Ícono de Skia seguido de un texto (reemplaza los emojis al inicio de títulos y etiquetas). */
export function IconLabel({ icon, children, size = 18, tone = 'gold', color, textStyle, style, numberOfLines }: Props) {
  return (
    <View style={[styles.row, style]}>
      <GoldIcon name={icon} size={size} tone={tone} color={color} />
      <Text style={[styles.text, textStyle]} numberOfLines={numberOfLines}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { flexShrink: 1 },
});

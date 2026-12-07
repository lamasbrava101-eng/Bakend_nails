import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { IconLabel } from '@/components/icons/IconLabel';
import { Chip } from '@/features/cart/ui';
import { colors, radius, typography } from '@/theme/theme';

/** Fase 4.6: cómo quiere el diseño. null = no eligió (por defecto). */
export type DesignPreference = 'AS_PHOTO' | 'WITH_CHANGES';

export const DESIGN_FIELD_LABEL = '¿Cómo lo quieres?';
export const DESIGN_FIELD_PLACEHOLDER = 'Ej. igual a la foto, o con cambios: otro color, sin piedras, más corto…';

/** Chips "Igual a la foto" / "Con cambios". Tocar la elegida la quita (vuelve a "sin elegir"). */
export function DesignPreferenceChips({
  value,
  onChange,
}: {
  value: DesignPreference | null;
  onChange: (v: DesignPreference | null) => void;
}) {
  const pick = (v: DesignPreference) => onChange(value === v ? null : v);
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        <Chip label="Igual a la foto" active={value === 'AS_PHOTO'} onPress={() => pick('AS_PHOTO')} />
        <Chip label="Con cambios" active={value === 'WITH_CHANGES'} onPress={() => pick('WITH_CHANGES')} />
      </View>
      {value === 'WITH_CHANGES' && <Text style={styles.hint}>Cuéntanos qué cambiarías</Text>}
    </View>
  );
}

/** Etiqueta para la manicurista / admin (y la clienta en solo lectura). */
export function DesignPreferenceTag({ value }: { value?: DesignPreference | null }) {
  if (value !== 'AS_PHOTO' && value !== 'WITH_CHANGES') return null;
  const asPhoto = value === 'AS_PHOTO';
  const color = asPhoto ? '#1F6B3A' : '#8A4B12';
  return (
    <View style={[styles.tag, asPhoto ? styles.tagAsPhoto : styles.tagChanges]}>
      <IconLabel icon={asPhoto ? 'checkCircle' : 'pencil'} size={14} tone="plain" color={color} textStyle={[styles.tagText, { color }]}>
        {asPhoto ? 'Igual a la foto' : 'Con cambios'}
      </IconLabel>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hint: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1 },
  tagAsPhoto: { backgroundColor: '#EAF6EE', borderColor: '#9FD3AE' },
  tagChanges: { backgroundColor: '#FFF7ED', borderColor: '#E6B17E' },
  tagText: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.xs },
});

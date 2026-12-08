import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DateTime } from 'luxon';
import { env } from '@/config/env';
import { formatDuration } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/theme/theme';

/** Hora/fecha de la API (UTC) en la zona del estudio. */
export function toStudio(iso: string): DateTime {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(env.studioTimeZone).setLocale('es');
}

/** "2 h 30 min – 3 horas" o una sola duración si el rango es fijo. */
export function formatRange(min: number, max: number): string {
  return min === max ? formatDuration(max) : `${formatDuration(min)} – ${formatDuration(max)}`;
}

/** Hora estimada de salida: "12:30 – 13:10" (o una sola hora). */
export function endRange(startIso: string, min: number, max: number): string {
  const start = toStudio(startIso);
  const a = start.plus({ minutes: min }).toFormat('HH:mm');
  const b = start.plus({ minutes: max }).toFormat('HH:mm');
  return a === b ? a : `${a} – ${b}`;
}

export function Chip({
  label,
  active,
  onPress,
  disabled,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[ui.chip, active ? ui.chipActive : ui.chipInactive, disabled && { opacity: 0.45 }]}
    >
      <Text style={[ui.chipText, active ? ui.chipTextActive : ui.chipTextInactive]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ label, value, strong, accent }: { label: string; value: string; strong?: boolean; accent?: boolean }) {
  return (
    <View style={ui.row}>
      <Text style={[ui.rowLabel, strong && ui.rowLabelStrong]}>{label}</Text>
      <Text style={[ui.rowValue, strong && ui.rowValueStrong, accent && ui.rowValueAccent]}>{value}</Text>
    </View>
  );
}

export const ui = StyleSheet.create({
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  cardAccent: { borderColor: colors.gold },
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, color: colors.cacao },
  sectionTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao },
  cardTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao, textAlign: 'center', lineHeight: typography.lineHeight.md, },
  text: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, lineHeight: typography.lineHeight.sm },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: typography.lineHeight.sm },
  strong: { fontFamily: typography.fontFamily.sansBold, color: colors.cacao },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark, lineHeight: typography.lineHeight.sm },
  price: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.gold },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipInactive: { backgroundColor: colors.nude, borderColor: colors.borderGold },
  chipText: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.xs },
  chipTextActive: { color: '#FFFFFF' },
  chipTextInactive: { color: colors.cacao },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
  },
  badgeText: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.xxs, lineHeight: typography.lineHeight.xxs, color: colors.cacao },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowLabel: { flex: 1, fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text },
  rowLabelStrong: { fontFamily: typography.fontFamily.sansBold, color: colors.cacao },
  rowValue: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.cacao, textAlign: 'right' },
  rowValueStrong: { fontFamily: typography.fontFamily.sansBold },
  rowValueAccent: { color: colors.gold, fontSize: typography.size.md },
  divider: { height: 1, backgroundColor: colors.borderGoldSoft, marginVertical: 4 },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    backgroundColor: colors.pearl,
    borderTopWidth: 1,
    borderTopColor: colors.borderGoldSoft,
  },
});

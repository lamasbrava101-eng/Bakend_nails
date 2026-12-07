import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppointmentStatus } from '@/features/booking/types';
import { formatDuration } from '@/lib/format';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { apptServices, type TimelineLayout } from './timeline';
import { designPhotoCount } from '@/features/design/DesignItemSection';

/** Alto en píxeles de cada minuto: 1 h = 72 px. */
const PX_PER_MIN = 1.2;
const LABEL_W = 46;

/** amarillo = pendiente, verde = confirmada, gris = completada. */
export const TIMELINE_COLORS: Partial<Record<AppointmentStatus, { bg: string; border: string; text: string }>> = {
  PENDING_PAYMENT: { bg: '#FFF4C7', border: '#E0B53D', text: '#6B4E00' },
  CONFIRMED: { bg: '#DDF3E3', border: '#5DB37A', text: '#1F5C34' },
  COMPLETED: { bg: '#ECECEC', border: '#A6A6A6', text: '#4A4A4A' },
};

export function DayTimeline({
  layout,
  selectedId,
  onSelect,
}: {
  layout: TimelineLayout;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const height = Math.max(layout.totalMin * PX_PER_MIN, 120);
  return (
    <View>
      <View style={styles.legend}>
        <Legend color="PENDING_PAYMENT" label="Pendiente" />
        <Legend color="CONFIRMED" label="Confirmada" />
        <Legend color="COMPLETED" label="Completada" />
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, styles.gapDot]} />
          <Text style={styles.legendText}>Libre</Text>
        </View>
      </View>

      <View style={[styles.track, { height }]}>
        {layout.hours.map((h) => {
          const top = h.diff(layout.dayStart, 'minutes').minutes * PX_PER_MIN;
          return (
            <View key={h.toISO()} style={[styles.hourRow, { top }]}>
              <Text style={styles.hourLabel}>{h.toFormat('HH:mm')}</Text>
              <View style={styles.hourLine} />
            </View>
          );
        })}

        {layout.gaps.map((g) => (
          <View
            key={`gap-${g.offsetMin}`}
            style={[styles.gap, { top: g.offsetMin * PX_PER_MIN + 2, height: g.lengthMin * PX_PER_MIN - 4 }]}
          >
            {g.lengthMin * PX_PER_MIN >= 26 && (
              <Text style={styles.gapText} numberOfLines={1}>
                Libre {g.start.toFormat('HH:mm')}–{g.end.toFormat('HH:mm')} · {formatDuration(g.lengthMin)}
              </Text>
            )}
          </View>
        ))}

        {layout.blocks.map((b) => {
          const c = TIMELINE_COLORS[b.appt.status] ?? TIMELINE_COLORS.COMPLETED!;
          const serviceH = b.serviceMin * PX_PER_MIN;
          const bufferH = b.bufferMin * PX_PER_MIN;
          const selected = selectedId === b.appt.id;
          return (
            <Pressable
              key={b.appt.id}
              onPress={() => onSelect(b.appt.id)}
              style={[styles.blockWrap, { top: b.offsetMin * PX_PER_MIN, height: serviceH + bufferH }]}
            >
              <View
                style={[
                  styles.block,
                  { height: serviceH, backgroundColor: c.bg, borderColor: selected ? colors.cacao : c.border },
                  selected && styles.blockSelected,
                ]}
              >
                <View style={styles.titleRow}>
                  <Text style={[styles.blockTitle, { color: c.text, flexShrink: 1 }]} numberOfLines={1}>
                    {b.start.toFormat('HH:mm')} · {b.appt.clientName || 'Clienta'}
                  </Text>
                  {designPhotoCount(b.appt) > 0 && (
                    <>
                      <GoldIcon name="camera" size={13} tone="plain" color={c.text} />
                      <Text style={[styles.blockTitle, { color: c.text }]}>{designPhotoCount(b.appt)}</Text>
                    </>
                  )}
                </View>
                {serviceH >= 40 && (
                  <Text style={[styles.blockText, { color: c.text }]} numberOfLines={1}>
                    {apptServices(b.appt)}
                  </Text>
                )}
                {serviceH >= 58 && (
                  <Text style={[styles.blockText, { color: c.text }]} numberOfLines={1}>
                    Sale {b.endEarliest.toFormat('HH:mm')}
                    {b.endEarliest.equals(b.endLatest) ? '' : `–${b.endLatest.toFormat('HH:mm')}`} · reservado hasta{' '}
                    {b.reservedUntil.toFormat('HH:mm')}
                  </Text>
                )}
              </View>
              {bufferH > 0 && (
                <View style={[styles.buffer, { height: bufferH, borderColor: c.border }]}>
                  {bufferH >= 14 && <Text style={styles.bufferText}>limpieza</Text>}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: AppointmentStatus; label: string }) {
  const c = TIMELINE_COLORS[color]!;
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: c.bg, borderColor: c.border }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 14, height: 14, borderRadius: 4, borderWidth: 1 },
  gapDot: { borderStyle: 'dashed', borderColor: colors.borderGold, backgroundColor: 'transparent' },
  legendText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
  track: {
    position: 'relative',
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    overflow: 'hidden',
  },
  hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start' },
  hourLabel: {
    width: LABEL_W,
    paddingLeft: 6,
    marginTop: -1,
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: 11,
    color: colors.textMuted,
  },
  hourLine: { flex: 1, height: 1, backgroundColor: colors.borderGoldSoft },
  gap: {
    position: 'absolute',
    left: LABEL_W + 4,
    right: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  gapText: { fontFamily: typography.fontFamily.sans, fontSize: 11, color: colors.textMuted },
  blockWrap: { position: 'absolute', left: LABEL_W + 4, right: 6 },
  block: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 8, paddingVertical: 4, overflow: 'hidden' },
  blockSelected: { borderWidth: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  blockTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: 12 },
  blockText: { fontFamily: typography.fontFamily.sans, fontSize: 11 },
  buffer: {
    borderWidth: 1,
    borderTopWidth: 0,
    borderStyle: 'dashed',
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
    backgroundColor: '#F7F2EA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bufferText: { fontFamily: typography.fontFamily.sans, fontSize: 10, color: colors.textMuted },
});

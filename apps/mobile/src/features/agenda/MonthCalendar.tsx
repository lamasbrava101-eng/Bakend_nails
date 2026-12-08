import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DateTime } from 'luxon';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { env } from '@/config/env';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';
import { CALENDAR_STATUSES, type CalendarStatus, type DayMarks, monthGrid } from './calendar';

export const STATUS_DOT: Record<CalendarStatus, string> = {
  PENDING_PAYMENT: '#E0A526',
  CONFIRMED: '#3E9B5F',
  COMPLETED: '#A39A96',
};

const STATUS_DOT_LABEL: Record<CalendarStatus, string> = {
  PENDING_PAYMENT: 'Por confirmar',
  CONFIRMED: 'Confirmada',
  COMPLETED: 'Completada',
};

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

type Props = {
  /** Cualquier fecha del mes que se muestra (YYYY-MM-DD). */
  month: string;
  selected: string;
  today: string;
  marks: Map<string, DayMarks>;
  isDayOff: (dayIso: string) => boolean;
  onSelectDay: (dayIso: string) => void;
  onChangeMonth: (delta: number) => void;
};

/** Calendario mensual de la agenda: hoy con borde dorado, día elegido en círculo dorado y un puntito por estado. */
export function MonthCalendar({ month, selected, today, marks, isDayOff, onSelectDay, onChangeMonth }: Props) {
  const weeks = useMemo(() => monthGrid(month), [month]);
  const title = DateTime.fromISO(month, { zone: env.studioTimeZone }).setLocale('es').toFormat('LLLL yyyy');

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Pressable onPress={() => onChangeMonth(-1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Mes anterior" style={styles.arrow}>
          <GoldIcon name="back" size={22} />
        </Pressable>
        <Text style={styles.title}>{title.charAt(0).toUpperCase() + title.slice(1)}</Text>
        <Pressable onPress={() => onChangeMonth(1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Mes siguiente" style={styles.arrow}>
          <View style={styles.flip}>
            <GoldIcon name="back" size={22} />
          </View>
        </Pressable>
      </View>

      <View style={styles.row}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.row}>
          {week.map((iso, di) => {
            if (!iso) return <View key={`e${di}`} style={styles.cell} />;
            const m = marks.get(iso);
            const isSelected = iso === selected;
            const isToday = iso === today;
            const off = isDayOff(iso);
            const statuses = CALENDAR_STATUSES.filter((s) => m?.[s]);
            const label = DateTime.fromISO(iso, { zone: env.studioTimeZone }).setLocale('es').toFormat("cccc d 'de' LLLL");
            return (
              <Pressable
                key={iso}
                onPress={() => onSelectDay(iso)}
                style={styles.cell}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={[
                  label,
                  isToday ? 'hoy' : null,
                  off ? 'sin atención' : null,
                  ...statuses.map((s) => STATUS_DOT_LABEL[s]),
                ]
                  .filter(Boolean)
                  .join(', ')}
              >
                <View style={[styles.dayCircle, isToday && styles.today, isSelected && styles.selected]}>
                  <Text style={[styles.dayText, off && styles.dayOff, isToday && styles.todayText, isSelected && styles.selectedText]}>
                    {Number(iso.slice(8, 10))}
                  </Text>
                </View>
                <View style={styles.dots}>
                  {statuses.map((s) => (
                    <View key={s} style={[styles.dot, { backgroundColor: STATUS_DOT[s] }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <View style={styles.legend}>
        {CALENDAR_STATUSES.map((s) => (
          <View key={s} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: STATUS_DOT[s] }]} />
            <Text style={styles.legendText}>{STATUS_DOT_LABEL[s]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    padding: spacing.md,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.nude },
  flip: { transform: [{ scaleX: -1 }] },
  title: {
    flex: 1,
    textAlign: 'center',
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  row: { flexDirection: 'row' },
  weekday: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
    color: colors.textMuted,
    paddingVertical: 4,
  },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3, minHeight: 50 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 2, borderColor: colors.gold },
  selected: { backgroundColor: colors.gold, borderColor: colors.gold },
  dayText: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.text },
  dayOff: { color: colors.textSoft, opacity: 0.55, textDecorationLine: 'line-through' },
  todayText: { fontFamily: typography.fontFamily.sansBold, color: colors.cacao },
  selectedText: { color: '#FFFFFF', fontFamily: typography.fontFamily.sansBold, opacity: 1 },
  dots: { flexDirection: 'row', gap: 3, height: 8, alignItems: 'center', marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: spacing.md,
    rowGap: 4,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderGoldSoft,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
});

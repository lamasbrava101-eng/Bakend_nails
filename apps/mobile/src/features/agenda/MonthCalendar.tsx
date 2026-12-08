import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DateTime } from 'luxon';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { env } from '@/config/env';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { CALENDAR_STATUSES, type CalendarStatus, type DayMarks, monthGrid } from './calendar';

export const STATUS_DOT: Record<CalendarStatus, string> = {
  PENDING_PAYMENT: '#E0A526',
  CONFIRMED: '#3E9B5F',
  COMPLETED: '#A39A96',
};

const STATUS_DOT_LABEL: Record<CalendarStatus, string> = {
  PENDING_PAYMENT: 'Pendiente',
  CONFIRMED: 'Confirmada',
  COMPLETED: 'Atendida',
};

/** Tope de agrandamiento de la letra en la cuadrícula: con más, 7 columnas no caben en un celular angosto. */
const CAL_MAX_SCALE = 1.4;

/** Paleta del calendario (tarjeta crema con detalles café, como el modelo de Nb_nails). */
const CAL = {
  card: '#FBF6EE',
  border: '#B89272',
  tab: '#D9C8AE',
  month: '#A26E3A',
  weekday: '#8B5E34',
  number: '#B39B85',
};

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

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

/** Calendario mensual de la agenda: hoy resaltado, día elegido en círculo dorado y un puntito por estado. */
export function MonthCalendar({ month, selected, today, marks, isDayOff, onSelectDay, onChangeMonth }: Props) {
  const weeks = useMemo(() => monthGrid(month), [month]);
  const monthDate = DateTime.fromISO(month, { zone: env.studioTimeZone }).setLocale('es');
  const monthName = monthDate.toFormat('LLLL').toUpperCase();
  const showYear = monthDate.year !== DateTime.fromISO(today, { zone: env.studioTimeZone }).year;

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.header}>
          <Pressable onPress={() => onChangeMonth(-1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Mes anterior" style={styles.arrow}>
            <GoldIcon name="back" size={20} tone="plain" color={CAL.number} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.month} accessibilityRole="header">
              {monthName}
            </Text>
            {showYear && <Text style={styles.year}>{monthDate.year}</Text>}
          </View>
          <Pressable onPress={() => onChangeMonth(1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Mes siguiente" style={styles.arrow}>
            <View style={styles.flip}>
              <GoldIcon name="back" size={20} tone="plain" color={CAL.number} />
            </View>
          </Pressable>
        </View>

        <View style={styles.row}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={styles.weekday} maxFontSizeMultiplier={CAL_MAX_SCALE}>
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
                  accessibilityLabel={[label, isToday ? 'hoy' : null, off ? 'sin atención' : null, ...statuses.map((s) => STATUS_DOT_LABEL[s])]
                    .filter(Boolean)
                    .join(', ')}
                >
                  <View style={[styles.dayCircle, isToday && styles.today, isSelected && styles.selected]}>
                    <Text maxFontSizeMultiplier={CAL_MAX_SCALE} style={[styles.dayText, off && styles.dayOff, isToday && styles.todayText, isSelected && styles.selectedText]}>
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
      {/* Pestaña decorativa arriba al centro */}
      <View style={styles.tab} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 10, marginBottom: spacing.lg },
  card: {
    backgroundColor: CAL.card,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: CAL.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  tab: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 78,
    height: 20,
    borderRadius: 4,
    backgroundColor: CAL.tab,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  month: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.xxl,
    lineHeight: typography.lineHeight.xxl,
    letterSpacing: 1,
    color: CAL.month,
    textAlign: 'center',
  },
  year: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.xs, color: CAL.number, letterSpacing: 1 },
  row: { flexDirection: 'row' },
  weekday: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
    color: CAL.weekday,
    paddingVertical: 4,
  },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 2, minHeight: 48 },
  // Mínimo 36: con la letra grande del sistema el círculo crece con el número (sin pasar del ancho de la columna)
  dayCircle: { minWidth: 36, minHeight: 36, maxWidth: '100%', paddingHorizontal: 2, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: colors.gold, backgroundColor: '#F4E9D8' },
  selected: { backgroundColor: colors.gold, borderColor: colors.gold },
  dayText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.md, lineHeight: typography.lineHeight.md, color: CAL.number, textAlign: 'center' },
  dayOff: { opacity: 0.4, textDecorationLine: 'line-through' },
  todayText: { fontFamily: typography.fontFamily.sansBold, color: CAL.weekday },
  selectedText: { color: '#FFFFFF', fontFamily: typography.fontFamily.sansBold, opacity: 1 },
  dots: { flexDirection: 'row', gap: 3, height: 8, alignItems: 'center', marginTop: 1 },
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
    borderTopColor: '#E8DCCB',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: CAL.weekday },
});

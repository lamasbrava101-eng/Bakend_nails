import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import type { AppointmentRecord } from '@/features/booking/types';
import { colors, spacing } from '@/theme/theme';
import { AppointmentCard } from './AppointmentCard';
import { DayTimeline } from './DayTimeline';
import { STATUS_DOT } from './MonthCalendar';
import { type CalendarStatus, isDayOff, studioDateOf } from './calendar';
import { capitalize, dayTitle, todayIso } from './format';
import { buildTimeline } from './timeline';
import { agendaStyles as styles } from './styles';
import { useAgendaActions, useAgendaData } from './useAgenda';

type DayView = 'list' | 'timeline';

/** Orden de las secciones del día. */
const DAY_SECTIONS: { status: CalendarStatus; title: string }[] = [
  { status: 'CONFIRMED', title: 'Confirmadas' },
  { status: 'PENDING_PAYMENT', title: 'Pendientes de pago' },
  { status: 'COMPLETED', title: 'Atendidas' },
];

/** Pantalla de un día de la agenda: citas por estado (lista) o línea de tiempo. */
export function AgendaDay({ date }: { date: string }) {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const { appointmentsQuery, studioQuery, appointments, lengthLabelMap, effectNameMap } = useAgendaData();
  const { actions, modals } = useAgendaActions();
  const [dayView, setDayView] = useState<DayView>('list');
  /** Tarjetas abiertas/cerradas a mano; sin entrada: las pendientes abiertas, el resto cerradas. */
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);

  const sections = useMemo(() => {
    const ofDay = appointments.filter((a) => studioDateOf(a.startAt) === date).sort((a, b) => a.startAt.localeCompare(b.startAt));
    return DAY_SECTIONS.map((s) => ({ ...s, items: ofDay.filter((a) => a.status === s.status) })).filter((s) => s.items.length > 0);
  }, [appointments, date]);

  const timeline = useMemo(
    () => buildTimeline(date, appointments, studioQuery.data?.openingHours ?? []),
    [date, appointments, studioQuery.data],
  );

  const isCardOpen = (appt: AppointmentRecord) => openCards[appt.id] ?? appt.status === 'PENDING_PAYMENT';
  const toggleCard = (appt: AppointmentRecord) => setOpenCards((prev) => ({ ...prev, [appt.id]: !isCardOpen(appt) }));
  /** Desde la línea de tiempo: abre la cita en la lista. */
  const openFromTimeline = (id: string) => {
    setOpenCards((prev) => ({ ...prev, [id]: true }));
    setFocusId(id);
    setDayView('list');
  };

  const title = !valid ? 'Día' : date === todayIso() ? `Hoy, ${dayTitle(date)}` : capitalize(dayTitle(date));
  const off = valid && isDayOff(date, studioQuery.data);

  return (
    <>
      <Stack.Screen options={{ title: valid ? capitalize(dayTitle(date)) : 'Agenda del día' }} />
      <Screen
        refreshControl={
          <RefreshControl refreshing={appointmentsQuery.isRefetching} onRefresh={() => void appointmentsQuery.refetch()} tintColor={colors.gold} />
        }
      >
        {!valid ? (
          <View style={styles.stateCard}>
            <Text style={styles.error}>La fecha no es válida.</Text>
          </View>
        ) : (
          <>
            <View style={{ marginBottom: spacing.sm }}>
              <Text style={styles.dayNavTitle}>{title}</Text>
              <Text style={styles.helper}>
                {off
                  ? 'Día sin atención'
                  : timeline.isOpen
                    ? `Atención ${timeline.dayStart.toFormat('HH:mm')}–${timeline.dayEnd.toFormat('HH:mm')}`
                    : 'Día sin horario de atención'}
              </Text>
            </View>

            <View style={styles.viewToggle}>
              {(['list', 'timeline'] as const).map((v) => {
                const active = dayView === v;
                return (
                  <Pressable
                    key={v}
                    onPress={() => setDayView(v)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.viewToggleBtn, active && styles.viewToggleBtnActive]}
                  >
                    <Text style={[styles.viewToggleText, active && styles.viewToggleTextActive]}>
                      {v === 'list' ? 'Lista' : 'Línea de tiempo'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {appointmentsQuery.isLoading ? (
              <View style={styles.stateCard}>
                <Text style={styles.helper}>Cargando citas…</Text>
              </View>
            ) : appointmentsQuery.isError ? (
              <View style={styles.stateCard}>
                <Text style={styles.error}>No se pudieron cargar las citas agendadas.</Text>
                <Button title="Reintentar" variant="secondary" onPress={() => void appointmentsQuery.refetch()} />
              </View>
            ) : dayView === 'timeline' ? (
              timeline.isOpen || timeline.blocks.length > 0 ? (
                <View style={{ marginBottom: spacing.xl }}>
                  <DayTimeline layout={timeline} selectedId={focusId} onSelect={openFromTimeline} />
                  <Text style={[styles.helper, { marginTop: spacing.sm }]}>Toca una cita para abrirla en la lista.</Text>
                </View>
              ) : (
                <View style={styles.stateCard}>
                  <Text style={styles.emptyTitle}>No hay citas para este día</Text>
                </View>
              )
            ) : sections.length === 0 ? (
              <View style={styles.stateCard}>
                <Text style={styles.emptyTitle}>No hay citas para este día</Text>
                <Text style={[styles.helper, { textAlign: 'center' }]}>Vuelve al calendario para elegir otro día.</Text>
              </View>
            ) : (
              <View style={{ gap: spacing.lg, marginBottom: spacing.xl }}>
                {sections.map((section) => (
                  <View key={section.status} style={{ gap: spacing.md }}>
                    <View style={styles.sectionHeader}>
                      <View style={[styles.sectionDot, { backgroundColor: STATUS_DOT[section.status] }]} />
                      <Text style={styles.sectionTitle}>
                        {section.title} ({section.items.length})
                      </Text>
                    </View>
                    {section.items.map((a) => (
                      <AppointmentCard
                        key={a.id}
                        appt={a}
                        actions={actions}
                        lengthLabelMap={lengthLabelMap}
                        effectNameMap={effectNameMap}
                        collapsible
                        open={isCardOpen(a)}
                        onToggle={() => toggleCard(a)}
                        focused={focusId === a.id}
                      />
                    ))}
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </Screen>
      {modals}
    </>
  );
}

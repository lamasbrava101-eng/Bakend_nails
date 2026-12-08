import React, { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { colors, spacing } from '@/theme/theme';
import { AppointmentCard } from './AppointmentCard';
import { MonthCalendar } from './MonthCalendar';
import { buildDayMarks, dayForMonth, isDayOff } from './calendar';
import { isUpcoming, todayIso } from './format';
import { agendaStyles as styles } from './styles';
import { useAgendaActions, useAgendaData, useStaffReminderSync } from './useAgenda';
import { DateTime } from 'luxon';
import { env } from '@/config/env';

type FilterKey = 'calendar' | 'upcoming' | 'all';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'calendar', label: 'Calendario' },
  { key: 'upcoming', label: 'Próximas' },
  { key: 'all', label: 'Todas' },
];

/** Pestaña Agenda del staff: calendario del mes (tocar un día abre la pantalla del día), Próximas y Todas. */
export function AgendaHome() {
  const { user, signOut } = useAuth();
  const [filter, setFilter] = useState<FilterKey>('calendar');
  const [selectedDay, setSelectedDay] = useState(todayIso);
  const { appointmentsQuery, studioQuery, appointments, lengthLabelMap, effectNameMap } = useAgendaData();
  const { actions, modals } = useAgendaActions();
  useStaffReminderSync(appointments);

  const today = todayIso();
  const dayMarks = useMemo(() => buildDayMarks(appointments), [appointments]);
  const studioConfig = studioQuery.data;
  const dayIsOff = useMemo(() => (iso: string) => isDayOff(iso, studioConfig), [studioConfig]);

  const listed = useMemo(() => {
    if (filter === 'upcoming') return appointments.filter(isUpcoming).sort((a, b) => a.startAt.localeCompare(b.startAt));
    if (filter === 'all') return [...appointments].sort((a, b) => b.startAt.localeCompare(a.startAt));
    return [];
  }, [appointments, filter]);

  const openDay = (iso: string) => {
    setSelectedDay(iso);
    router.push(`/(manicurist)/day/${iso}` as Href);
  };
  const changeMonth = (delta: number) => {
    const month = DateTime.fromISO(selectedDay, { zone: env.studioTimeZone }).startOf('month').plus({ months: delta }).toISODate()!;
    setSelectedDay(dayForMonth(month, todayIso()));
  };

  const onLogout = () => {
    Alert.alert('Cerrar sesión', '¿Deseas salir de tu cuenta?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  return (
    <>
      <Screen
        refreshControl={
          <RefreshControl refreshing={appointmentsQuery.isRefetching} onRefresh={() => void appointmentsQuery.refetch()} tintColor={colors.gold} />
        }
      >
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>Nb_nails · {user?.role === 'ADMIN' ? 'Administración' : 'Manicurista'}</Text>
              <Text style={styles.title}>Agenda</Text>
              <Text style={styles.subtitle}>Toca un día del calendario para ver sus citas.</Text>
            </View>
            <Button title="Salir" variant="ghost" onPress={onLogout} style={styles.logoutBtn} />
          </View>
        </View>

        <View style={styles.filtersRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.filterChip, active ? styles.filterChipActive : styles.filterChipInactive]}
              >
                <Text style={[styles.filterChipText, active ? styles.filterChipTextActive : styles.filterChipTextInactive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {appointmentsQuery.isError ? (
          <View style={styles.stateCard}>
            <Text style={styles.error}>No se pudieron cargar las citas agendadas.</Text>
            <Button title="Reintentar" variant="secondary" onPress={() => void appointmentsQuery.refetch()} />
          </View>
        ) : filter === 'calendar' ? (
          <>
            <MonthCalendar
              month={selectedDay}
              selected={selectedDay}
              today={today}
              marks={dayMarks}
              isDayOff={dayIsOff}
              onSelectDay={openDay}
              onChangeMonth={changeMonth}
            />
            {appointmentsQuery.isLoading && <Text style={[styles.helper, { textAlign: 'center' }]}>Cargando citas…</Text>}
          </>
        ) : appointmentsQuery.isLoading ? (
          <View style={styles.stateCard}>
            <Text style={styles.helper}>Cargando citas…</Text>
          </View>
        ) : listed.length === 0 ? (
          <View style={styles.stateCard}>
            <Text style={styles.helper}>No hay citas para mostrar en este filtro.</Text>
          </View>
        ) : (
          <View style={{ gap: spacing.md, marginBottom: spacing.xl }}>
            {listed.map((a) => (
              <AppointmentCard key={a.id} appt={a} actions={actions} lengthLabelMap={lengthLabelMap} effectNameMap={effectNameMap} />
            ))}
          </View>
        )}
      </Screen>
      {modals}
    </>
  );
}

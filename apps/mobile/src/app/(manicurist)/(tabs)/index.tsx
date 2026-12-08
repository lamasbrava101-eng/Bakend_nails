import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { router } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import { useAuth } from '@/auth/AuthContext';
import { approveAppointment, completeAppointmentWork, getStaffAppointments, getStudioConfig, rejectAppointment } from '@/features/booking/api';
import type { AppointmentRecord } from '@/features/booking/types';
import { getEffects, getLengths } from '@/features/catalog/api';
import { DayTimeline } from '@/features/agenda/DayTimeline';
import { MonthCalendar, STATUS_DOT } from '@/features/agenda/MonthCalendar';
import { CALENDAR_STATUSES, type CalendarStatus, buildDayMarks, dayForMonth, isDayOff, studioDateOf } from '@/features/agenda/calendar';
import { DesignReadOnly, designPhotoCount } from '@/features/design/DesignItemSection';
import { apptDurations, apptServices, buildTimeline } from '@/features/agenda/timeline';
import { AREA_LABELS } from '@/features/catalog/types';
import { syncAppointmentReminders } from '@/lib/appointmentNotifications';
import { env } from '@/config/env';
import { formatMoney } from '@/lib/format';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

type FilterKey = 'day' | 'upcoming' | 'all';
type DayView = 'list' | 'timeline';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'day', label: 'Calendario' },
  { key: 'upcoming', label: 'Próximas' },
  { key: 'all', label: 'Todas' },
];

function statusLabel(status: AppointmentRecord['status']): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Pendiente de pago';
    case 'CONFIRMED':
      return 'Confirmada';
    case 'COMPLETED':
      return 'Completada';
    case 'CANCELLED':
      return 'Cancelada';
    case 'EXPIRED':
      return 'Expirada';
    default:
      return status;
  }
}

function statusColors(status: AppointmentRecord['status']) {
  switch (status) {
    case 'CONFIRMED':
      return { bg: '#EAF6EE', border: '#9FD3AE', text: '#1F6B3A' };
    case 'PENDING_PAYMENT':
      return { bg: '#FFF7ED', border: '#E6B17E', text: '#8A4B12' };
    case 'COMPLETED':
      return { bg: '#EEF3FF', border: '#B8C7F0', text: '#2F4DA3' };
    case 'CANCELLED':
    case 'EXPIRED':
      return { bg: '#F6ECEB', border: '#D8B7B2', text: '#8A3A32' };
    default:
      return { bg: colors.nude, border: colors.borderGold, text: colors.cacao };
  }
}

function formatShift(appt: AppointmentRecord): string {
  const start = DateTime.fromISO(appt.startAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  const end = DateTime.fromISO(appt.endAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  if (!start.isValid || !end.isValid) return '-';
  if (appt.durationMaxMin == null) return `${start.toFormat('HH:mm')} - ${end.toFormat('HH:mm')}`;
  const { min, max } = apptDurations(appt);
  const a = start.plus({ minutes: min }).toFormat('HH:mm');
  const b = start.plus({ minutes: max }).toFormat('HH:mm');
  return `${start.toFormat('HH:mm')} - ${a === b ? a : `${a}–${b}`}`;
}

function todayIso(): string {
  return DateTime.now().setZone(env.studioTimeZone).toISODate()!;
}

function formatDateLine(appt: AppointmentRecord): string {
  const start = DateTime.fromISO(appt.startAt, { zone: 'utc' }).setZone(env.studioTimeZone).setLocale('es');
  if (!start.isValid) return appt.startAt;
  return start.toFormat("cccc d 'de' LLLL yyyy");
}

function isOnDay(appt: AppointmentRecord, dayIso: string): boolean {
  return studioDateOf(appt.startAt) === dayIso;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const SECTION_TITLES: Record<CalendarStatus, string> = {
  PENDING_PAYMENT: 'Por confirmar',
  CONFIRMED: 'Confirmadas',
  COMPLETED: 'Completadas',
};

function isUpcoming(appt: AppointmentRecord): boolean {
  const start = DateTime.fromISO(appt.startAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  const now = DateTime.now().setZone(env.studioTimeZone);
  if (!start.isValid) return false;
  return start >= now.startOf('day') && (appt.status === 'CONFIRMED' || appt.status === 'PENDING_PAYMENT');
}

export default function AgendaScreen() {
  const { user, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<FilterKey>('day');
  const [day, setDay] = useState(todayIso);
  const [dayView, setDayView] = useState<DayView>('list');
  /** Tarjetas abiertas/cerradas a mano; sin entrada: "Por confirmar" abierta, el resto cerrada. */
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const [selectedAppt, setSelectedAppt] = useState<AppointmentRecord | null>(null);
  const [workNotes, setWorkNotes] = useState('');
  const [attendedShift, setAttendedShift] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [voucherAppt, setVoucherAppt] = useState<AppointmentRecord | null>(null);

  const appointmentsQuery = useQuery({
    queryKey: ['staff', 'appointments'],
    queryFn: () => getStaffAppointments(),
  });

  const studioQuery = useQuery({ queryKey: ['studio-config', 'staff'], queryFn: getStudioConfig, staleTime: 60_000 });

  const lengthsQuery = useQuery({
    queryKey: ['catalog', 'lengths'],
    queryFn: getLengths,
    staleTime: 5 * 60_000,
  });

  const effectsQuery = useQuery({
    queryKey: ['catalog', 'effects'],
    queryFn: getEffects,
    staleTime: 5 * 60_000,
  });

  const lengthLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lengthsQuery.data ?? []) map.set(l.code, l.label);
    return map;
  }, [lengthsQuery.data]);

  const effectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of effectsQuery.data ?? []) map.set(e.id, e.name);
    return map;
  }, [effectsQuery.data]);

  const appointments = useMemo(() => appointmentsQuery.data ?? [], [appointmentsQuery.data]);

  useEffect(() => {
    void syncAppointmentReminders(appointments, 'staff');
  }, [appointments]);

  const filtered = useMemo(() => {
    const list = [...appointments];
    if (filter === 'day') {
      const ofDay = list.filter((a) => isOnDay(a, day)).sort((a, b) => a.startAt.localeCompare(b.startAt));
      // La cita tocada en la línea de tiempo va primero
      return focusId ? [...ofDay.filter((a) => a.id === focusId), ...ofDay.filter((a) => a.id !== focusId)] : ofDay;
    }
    if (filter === 'upcoming') return list.filter(isUpcoming).sort((a, b) => a.startAt.localeCompare(b.startAt));
    return list.sort((a, b) => b.startAt.localeCompare(a.startAt));
  }, [appointments, filter, day, focusId]);

  const timeline = useMemo(
    () => buildTimeline(day, appointments, studioQuery.data?.openingHours ?? []),
    [day, appointments, studioQuery.data],
  );
  const dayLabel = DateTime.fromISO(day, { zone: env.studioTimeZone }).setLocale('es');
  const today = todayIso();
  const dayMarks = useMemo(() => buildDayMarks(appointments), [appointments]);
  const studioConfig = studioQuery.data;
  const dayIsOff = useMemo(() => (iso: string) => isDayOff(iso, studioConfig), [studioConfig]);

  /** Citas del día elegido agrupadas por estado (canceladas y expiradas no salen en el calendario). */
  const daySections = useMemo(() => {
    const ofDay = appointments.filter((a) => isOnDay(a, day)).sort((a, b) => a.startAt.localeCompare(b.startAt));
    return CALENDAR_STATUSES.map((status) => ({ status, items: ofDay.filter((a) => a.status === status) })).filter(
      (s) => s.items.length > 0,
    );
  }, [appointments, day]);

  const selectDay = (iso: string) => {
    setDay(iso);
    setFocusId(null);
  };
  const changeMonth = (delta: number) => {
    const month = dayLabel.startOf('month').plus({ months: delta }).toISODate()!;
    selectDay(dayForMonth(month, todayIso()));
  };
  const isCardOpen = (appt: AppointmentRecord) => openCards[appt.id] ?? appt.status === 'PENDING_PAYMENT';
  const toggleCard = (appt: AppointmentRecord) => setOpenCards((prev) => ({ ...prev, [appt.id]: !isCardOpen(appt) }));
  /** Desde la línea de tiempo: abre la cita en la lista. */
  const openFromTimeline = (id: string) => {
    setOpenCards((prev) => ({ ...prev, [id]: true }));
    setFocusId(id);
    setDayView('list');
  };

  const completeMutation = useMutation({
    mutationFn: (vars: { id: string; workNotes?: string; attendedShift?: string; attendedAt?: string }) =>
      completeAppointmentWork(vars.id, {
        workNotes: vars.workNotes,
        attendedShift: vars.attendedShift,
        attendedAt: vars.attendedAt,
      }),
    onSuccess: async () => {
      setFormError(null);
      setSelectedAppt(null);
      setWorkNotes('');
      setAttendedShift('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['staff', 'appointments'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'clients'] }),
      ]);
      Alert.alert('Trabajo registrado', 'La cita fue marcada como completada correctamente.');
    },
    onError: (e: any) => {
      setFormError(e?.message || 'No se pudo registrar el trabajo realizado.');
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (vars: { id: string; action: 'approve' | 'reject' }) =>
      vars.action === 'approve' ? approveAppointment(vars.id) : rejectAppointment(vars.id),
    onSuccess: async (_data, vars) => {
      setVoucherAppt(null);
      await queryClient.invalidateQueries({ queryKey: ['staff', 'appointments'] });
      Alert.alert(
        vars.action === 'approve' ? 'Cita confirmada' : 'Comprobante rechazado',
        vars.action === 'approve'
          ? 'El anticipo fue aprobado y la cita quedó confirmada.'
          : 'La cita fue cancelada por comprobante no válido.',
      );
    },
    onError: (e: any) => {
      Alert.alert('No se pudo actualizar la cita', e?.message || 'Intenta nuevamente.');
    },
  });

  const confirmReview = (appt: AppointmentRecord, action: 'approve' | 'reject') => {
    const approve = action === 'approve';
    Alert.alert(
      approve ? 'Aprobar comprobante' : 'Rechazar comprobante',
      approve
        ? `¿Confirmas que recibiste el anticipo de ${appt.clientName || 'la clienta'}? La cita quedará confirmada.`
        : `¿Rechazar el comprobante de ${appt.clientName || 'la clienta'}? La cita se cancelará y el turno quedará libre.`,
      [
        { text: 'Volver', style: 'cancel' },
        {
          text: approve ? 'Aprobar' : 'Rechazar',
          style: approve ? 'default' : 'destructive',
          onPress: () => reviewMutation.mutate({ id: appt.id, action }),
        },
      ],
    );
  };

  const openComplete = (appt: AppointmentRecord) => {
    setSelectedAppt(appt);
    setWorkNotes(appt.workNotes || '');
    setAttendedShift(appt.attendedShift || formatShift(appt));
    setFormError(null);
  };

  const submitComplete = () => {
    if (!selectedAppt) return;
    setFormError(null);
    const notes = workNotes.trim();
    const shift = attendedShift.trim();
    if (!shift) {
      setFormError('Indica el turno atendido.');
      return;
    }
    completeMutation.mutate({
      id: selectedAppt.id,
      workNotes: notes || undefined,
      attendedShift: shift,
      attendedAt: new Date().toISOString(),
    });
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

  const openWhatsAppReminder = async (appt: AppointmentRecord) => {
    const phoneDigits = String(appt.clientPhone || '').replace(/\D/g, '');
    if (!phoneDigits) {
      Alert.alert('Sin número de WhatsApp', 'Esta cita no tiene un número de teléfono válido para la clienta.');
      return;
    }
    const shift = formatShift(appt);
    const service = appt.serviceName || 'Servicio';
    const name = appt.clientName || 'Clienta';
    const message = `Hola ${name}, te recordamos tu cita en Nb_nails hoy a las ${shift} (${service}). ¡Te esperamos!`;
    const url = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert('No se pudo abrir WhatsApp', 'Verifica que WhatsApp esté instalado o intenta nuevamente.');
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert('No se pudo abrir WhatsApp', 'Intenta nuevamente en un momento.');
    }
  };

  /** collapsible: tarjeta del calendario, con resumen (hora, clienta, servicios, fotos) que se abre al tocarla. */
  const renderAppointment = (appt: AppointmentRecord, collapsible = false) => {
    const open = !collapsible || isCardOpen(appt);
    const sc = statusColors(appt.status);
    const lengthLabel = lengthLabelMap.get(appt.length) || appt.length;
    const addonNames = (appt.effectIds || []).map((id) => effectNameMap.get(id)).filter(Boolean) as string[];
    const hasItems = (appt.items?.length ?? 0) > 0;
    const addonsText = addonNames.length > 0 ? addonNames.join(', ') : (appt.effectIds?.length ? `${appt.effectIds.length} adicional(es)` : 'Sin adicionales');

    return (
      <View key={appt.id} style={[styles.apptCard, focusId === appt.id && styles.apptCardFocus]}>
        {collapsible && (
          <Pressable
            onPress={() => toggleCard(appt)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityHint={open ? 'Oculta el detalle de la cita' : 'Muestra el detalle de la cita'}
            style={({ pressed }) => [styles.apptHeader, pressed && { opacity: 0.7 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.apptTime}>{formatShift(appt)}</Text>
              <Text style={styles.clientName}>{appt.clientName || 'Clienta'}</Text>
              <Text style={styles.clientMeta}>{apptServices(appt)}</Text>
              {designPhotoCount(appt) > 0 && (
                <IconLabel icon="camera" size={14} style={{ marginTop: 2 }} textStyle={styles.designBadge}>
                  {designPhotoCount(appt)}
                </IconLabel>
              )}
            </View>
            <View style={{ alignItems: 'flex-end', gap: spacing.sm }}>
              <View style={[styles.statusBadge, { backgroundColor: sc.bg, borderColor: sc.border }]}>
                <Text style={[styles.statusBadgeText, { color: sc.text }]}>{statusLabel(appt.status)}</Text>
              </View>
              <Text style={styles.toggleText}>{open ? 'Ocultar' : 'Ver detalle'}</Text>
            </View>
          </Pressable>
        )}
        {collapsible && open && <Text style={styles.clientMeta}>{appt.clientPhone || '-'} · {appt.clientEmail || '-'}</Text>}
        {!collapsible && (
        <View style={styles.apptHeader}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.clientName}>{appt.clientName || 'Clienta'}</Text>
            <Text style={styles.clientMeta}>{appt.clientPhone || '-'} · {appt.clientEmail || '-'}</Text>
            {designPhotoCount(appt) > 0 && (
              <IconLabel icon="camera" size={14} style={{ marginTop: 2 }} textStyle={styles.designBadge}>
                {designPhotoCount(appt)} {designPhotoCount(appt) === 1 ? 'foto' : 'fotos'} de diseño
              </IconLabel>
            )}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: sc.bg, borderColor: sc.border }]}>
            <Text style={[styles.statusBadgeText, { color: sc.text }]}>{statusLabel(appt.status)}</Text>
          </View>
        </View>
        )}

        {open && (
        <>
        <View style={styles.infoGrid}>
          <Info label={hasItems ? 'Servicios' : 'Servicio'} value={apptServices(appt)} />
          <Info label="Fecha" value={formatDateLine(appt)} />
          <Info label="Inicio" value={timeOf(appt.startAt)} />
          <Info label="Fin aproximado" value={endRangeOf(appt)} />
          <Info label="Reservado hasta" value={timeOf(appt.endAt)} />
          {hasItems ? (
            appt.items!.map((item, idx) => (
              <View key={`${item.serviceId}-${idx}`}>
                <Info
                  label={`· ${item.serviceName} (${AREA_LABELS[item.area] ?? item.area})`}
                  value={[
                    item.length ? lengthLabelMap.get(item.length) || item.length : null,
                    ...(item.effectIds || []).map((id) => effectNameMap.get(id)).filter(Boolean),
                    item.includeRemoval ? 'con retiro' : null,
                    formatMoney(item.price),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                {/* Fase 4.5: diseño de la clienta para ESTE servicio (toca una foto para verla en grande) */}
                <DesignReadOnly item={item} size={56} />
              </View>
            ))
          ) : (
            <>
              <Info label="Largo" value={lengthLabel} />
              <Info label="Adicionales" value={addonsText} />
              <Info label="Retiro" value={appt.includeRemoval ? 'Con retiro' : 'Sin retiro'} />
            </>
          )}
          <Info label="Total" value={formatMoney(appt.priceTotal)} />
        </View>

        {appt.status === 'COMPLETED' && (
          <View style={styles.workBox}>
            <Text style={styles.workTitle}>Trabajo realizado</Text>
            <Text style={styles.workText}>Turno atendido: {appt.attendedShift || formatShift(appt)}</Text>
            <Text style={styles.workText}>Detalle: {appt.workNotes?.trim() || 'Sin notas registradas.'}</Text>
          </View>
        )}

        {appt.status === 'PENDING_PAYMENT' && (
          appt.voucherUrl ? (
            <View style={styles.cardActions}>
              <Text style={styles.pendingNote}>Comprobante recibido: revisa que el depósito llegó a la cuenta del estudio.</Text>
              <Button title="Ver comprobante" variant="secondary" onPress={() => setVoucherAppt(appt)} />
              <Button title="Aprobar anticipo" onPress={() => confirmReview(appt, 'approve')} disabled={reviewMutation.isPending} />
              <Button title="Rechazar" variant="ghost" onPress={() => confirmReview(appt, 'reject')} disabled={reviewMutation.isPending} />
            </View>
          ) : (
            <Text style={styles.pendingNote}>Esperando que la clienta suba el comprobante de anticipo.</Text>
          )
        )}

        {appt.status === 'CONFIRMED' && (
          <View style={styles.cardActions}>
            <Button title="Recordar por WhatsApp" icon="whatsapp" variant="secondary" onPress={() => void openWhatsAppReminder(appt)} />
            <Button title="Registrar trabajo realizado" onPress={() => openComplete(appt)} />
          </View>
        )}
        </>
        )}
      </View>
    );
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
              <Text style={styles.subtitle}>Consulta citas agendadas y registra el trabajo realizado.</Text>
            </View>
            <Button title="Salir" variant="ghost" onPress={onLogout} style={styles.logoutBtn} />
          </View>
        </View>

        <View style={styles.filtersRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[styles.filterChip, active ? styles.filterChipActive : styles.filterChipInactive]}>
                <Text style={[styles.filterChipText, active ? styles.filterChipTextActive : styles.filterChipTextInactive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {filter === 'day' && (
          <>
            <MonthCalendar
              month={day}
              selected={day}
              today={today}
              marks={dayMarks}
              isDayOff={dayIsOff}
              onSelectDay={selectDay}
              onChangeMonth={changeMonth}
            />
            <View style={styles.dayHeader}>
              <Pressable style={{ flex: 1 }} onPress={() => selectDay(todayIso())} accessibilityRole="button" accessibilityHint="Vuelve a hoy">
                <Text style={styles.dayNavTitle}>
                  {day === today ? `Hoy, ${dayLabel.toFormat("cccc d 'de' LLLL")}` : capitalize(dayLabel.toFormat("cccc d 'de' LLLL"))}
                </Text>
                <Text style={styles.helper}>
                  {dayIsOff(day)
                    ? 'Día sin atención'
                    : timeline.isOpen
                      ? `Atención ${timeline.dayStart.toFormat('HH:mm')}–${timeline.dayEnd.toFormat('HH:mm')}`
                      : 'Día sin horario de atención'}
                </Text>
              </Pressable>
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
          </>
        )}
        {filter === 'day' && dayView === 'timeline' && !appointmentsQuery.isLoading && !appointmentsQuery.isError && (
          (timeline.isOpen || timeline.blocks.length > 0) ? (
            <View style={{ marginBottom: spacing.xl }}>
              <DayTimeline layout={timeline} selectedId={focusId} onSelect={openFromTimeline} />
              <Text style={[styles.helper, { marginTop: spacing.sm }]}>Toca una cita para abrirla en la lista.</Text>
            </View>
          ) : (
            <View style={styles.stateCard}>
              <Text style={styles.helper}>No hay citas para este día.</Text>
            </View>
          )
        )}

        {filter === 'day' && dayView === 'timeline' ? null : appointmentsQuery.isLoading ? (
          <View style={styles.stateCard}><Text style={styles.helper}>Cargando citas…</Text></View>
        ) : appointmentsQuery.isError ? (
          <View style={styles.stateCard}>
            <Text style={styles.error}>No se pudieron cargar las citas agendadas.</Text>
            <Button title="Reintentar" variant="secondary" onPress={() => void appointmentsQuery.refetch()} />
          </View>
        ) : filter === 'day' ? (
          daySections.length === 0 ? (
            <View style={styles.stateCard}>
              <Text style={styles.emptyTitle}>No hay citas para este día</Text>
              <Text style={styles.helper}>Elige otro día en el calendario o desliza hacia abajo para actualizar.</Text>
            </View>
          ) : (
            <View style={{ gap: spacing.lg, marginBottom: spacing.xl }}>
              {daySections.map((section) => (
                <View key={section.status} style={{ gap: spacing.md }}>
                  <View style={styles.sectionHeader}>
                    <View style={[styles.sectionDot, { backgroundColor: STATUS_DOT[section.status] }]} />
                    <Text style={styles.sectionTitle}>
                      {SECTION_TITLES[section.status]} ({section.items.length})
                    </Text>
                  </View>
                  {section.items.map((a) => renderAppointment(a, true))}
                </View>
              ))}
            </View>
          )
        ) : filtered.length === 0 ? (
          <View style={styles.stateCard}>
            <Text style={styles.helper}>No hay citas para mostrar en este filtro.</Text>
          </View>
        ) : (
          <View style={{ gap: spacing.md, marginBottom: spacing.xl }}>{filtered.map((a) => renderAppointment(a))}</View>
        )}
      </Screen>

      <Modal
        visible={!!selectedAppt}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!completeMutation.isPending) setSelectedAppt(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView contentContainerStyle={{ gap: spacing.md }}>
              <Text style={styles.modalTitle}>Registrar trabajo realizado</Text>
              {selectedAppt && (
                <View style={styles.modalSummary}>
                  <Text style={styles.modalSummaryTitle}>{selectedAppt.clientName}</Text>
                  <Text style={styles.modalSummaryText}>{selectedAppt.serviceName}</Text>
                  <Text style={styles.modalSummaryText}>{formatDateLine(selectedAppt)} · {formatShift(selectedAppt)}</Text>
                </View>
              )}
              <Input
                label="Turno atendido"
                value={attendedShift}
                onChangeText={setAttendedShift}
                placeholder="Ej. 08:00 - 11:00"
              />
              <Input
                label="Detalle del trabajo realizado"
                value={workNotes}
                onChangeText={setWorkNotes}
                placeholder="Describe el servicio aplicado, detalles del trabajo realizado, observaciones, etc."
                multiline
              />
              {!!formError && <Text style={styles.error}>{formError}</Text>}
              <View style={styles.modalActions}>
                <Button title="Cancelar" variant="ghost" onPress={() => setSelectedAppt(null)} disabled={completeMutation.isPending} style={{ flex: 1 }} />
                <Button
                  title={completeMutation.isPending ? 'Guardando...' : 'Guardar y completar'}
                  onPress={submitComplete}
                  loading={completeMutation.isPending}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={!!voucherAppt} transparent animationType="fade" onRequestClose={() => setVoucherAppt(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView contentContainerStyle={{ gap: spacing.md }}>
              <Text style={styles.modalTitle}>Comprobante de anticipo</Text>
              {voucherAppt && (
                <>
                  <Text style={styles.modalSummaryText}>
                    {voucherAppt.clientName} · {formatDateLine(voucherAppt)} · {formatShift(voucherAppt)}
                  </Text>
                  {voucherAppt.voucherUrl ? (
                    <Image source={{ uri: voucherAppt.voucherUrl }} style={styles.voucherImage} resizeMode="contain" />
                  ) : (
                    <Text style={styles.helper}>No hay imagen disponible.</Text>
                  )}
                  <Text style={styles.helper}>El enlace de la imagen vence en 15 minutos. Si no carga, cierra y actualiza la agenda.</Text>
                  <View style={styles.modalActions}>
                    <Button title="Rechazar" variant="ghost" onPress={() => confirmReview(voucherAppt, 'reject')} disabled={reviewMutation.isPending} style={{ flex: 1 }} />
                    <Button title="Aprobar" onPress={() => confirmReview(voucherAppt, 'approve')} loading={reviewMutation.isPending} style={{ flex: 1 }} />
                  </View>
                </>
              )}
              <Button title="Cerrar" variant="secondary" onPress={() => setVoucherAppt(null)} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function timeOf(iso: string): string {
  const d = DateTime.fromISO(iso, { zone: 'utc' }).setZone(env.studioTimeZone);
  return d.isValid ? d.toFormat('HH:mm') : '-';
}

/** Salida aproximada "12:30–13:10"; en citas viejas, el fin del turno. */
function endRangeOf(appt: AppointmentRecord): string {
  if (appt.durationMaxMin == null) return timeOf(appt.endAt);
  const start = DateTime.fromISO(appt.startAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  const { min, max } = apptDurations(appt);
  const a = start.plus({ minutes: min }).toFormat('HH:mm');
  const b = start.plus({ minutes: max }).toFormat('HH:mm');
  return a === b ? a : `${a} – ${b}`;
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoItem}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pendingNote: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: '#8A4B12',
    lineHeight: 20,
  },
  voucherImage: {
    width: '100%',
    height: 420,
    borderRadius: radius.lg,
    backgroundColor: colors.nude,
  },
  hero: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  eyebrow: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
    marginTop: 2,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 4,
    lineHeight: 20,
  },
  logoutBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
  },
  filtersRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  filterChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  filterChipInactive: {
    backgroundColor: colors.pearl,
    borderColor: colors.borderGold,
  },
  filterChipText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.sm,
  },
  filterChipTextActive: { color: '#FFFFFF' },
  filterChipTextInactive: { color: colors.cacao },
  stateCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: 20,
  },
  error: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.dangerDark,
    lineHeight: 20,
  },
  apptCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.md,
    ...shadow.soft,
  },
  apptCardFocus: { borderColor: colors.gold, borderWidth: 2 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  dayNavTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  viewToggle: {
    flexDirection: 'row',
    backgroundColor: colors.nude,
    borderRadius: radius.pill,
    padding: 4,
    marginBottom: spacing.lg,
  },
  viewToggleBtn: { flex: 1, minHeight: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  viewToggleBtnActive: { backgroundColor: colors.gold },
  viewToggleText: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao, textAlign: 'center' },
  viewToggleTextActive: { color: '#FFFFFF' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sectionDot: { width: 10, height: 10, borderRadius: 5 },
  sectionTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.lg, color: colors.cacao },
  emptyTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.lg, color: colors.cacao, textAlign: 'center' },
  apptTime: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.gold },
  toggleText: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.xs, color: colors.cacao, textDecorationLine: 'underline' },
  cardActions: {
    gap: spacing.sm,
  },
  apptHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  clientName: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  clientMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
  },
  designBadge: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.xs,
    color: colors.gold,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: 11,
  },
  infoGrid: {
    gap: 6,
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoLabel: {
    flex: 1,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  infoValue: {
    flex: 1,
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
    textAlign: 'right',
  },
  workBox: {
    backgroundColor: '#EEF3FF',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#B8C7F0',
    gap: 4,
  },
  workTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: '#2F4DA3',
  },
  workText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  modalCard: {
    maxHeight: '85%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  modalTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  modalSummary: {
    backgroundColor: colors.pearl,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: 2,
  },
  modalSummaryTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  modalSummaryText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});

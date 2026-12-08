import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { cancelMyAppointment, getMyAppointments } from '@/features/booking/api';
import type { AppointmentRecord } from '@/features/booking/types';
import { getEffects, getLengths } from '@/features/catalog/api';
import { syncAppointmentReminders } from '@/lib/appointmentNotifications';
import { env } from '@/config/env';
import { formatMoney } from '@/lib/format';
import { SalonLocationCard, hasSalonLocation } from '@/features/location/SalonLocationCard';
import { AREA_LABELS } from '@/features/catalog/types';
import { DesignItemEditor, DesignReadOnly, canEditDesign } from '@/features/design/DesignItemSection';
import { useClientNotices } from '@/features/notifications/ClientNotices';
import { colors, radius, shadow, spacing, typography, centerText } from '@/theme/theme';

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

function toLocal(iso: string) {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(env.studioTimeZone).setLocale('es');
}

/** Inicio y salida aproximada (inicio + rango de duración). endAt incluye la limpieza: no se muestra. */
function formatShift(appt: AppointmentRecord): string {
  const s = toLocal(appt.startAt);
  if (!s.isValid) return '-';
  const min = appt.durationMinMin ?? appt.durationMin;
  const max = appt.durationMaxMin ?? appt.durationMin;
  const a = s.plus({ minutes: min }).toFormat('HH:mm');
  const b = s.plus({ minutes: max }).toFormat('HH:mm');
  return `${s.toFormat('HH:mm')} · salida aprox. ${a === b ? a : `${a}–${b}`}`;
}

/** Cita esperando el anticipo y aún dentro del plazo para pagarlo. */
function canPay(appt: AppointmentRecord): boolean {
  if (appt.status !== 'PENDING_PAYMENT' || appt.voucherUploadedAt) return false;
  const deadline = appt.paymentDeadline
    ? new Date(appt.paymentDeadline).getTime()
    : new Date(appt.createdAt).getTime() + 15 * 60_000;
  return deadline > Date.now();
}

function paymentNote(appt: AppointmentRecord): string | null {
  if (appt.status !== 'PENDING_PAYMENT') return null;
  return appt.voucherUploadedAt ? 'Comprobante en revisión' : 'Falta subir el comprobante';
}

function formatDateShort(appt: AppointmentRecord): string {
  const s = toLocal(appt.startAt);
  return s.isValid ? s.toFormat("ccc d LLL yyyy") : appt.startAt;
}

function formatDateLong(appt: AppointmentRecord): string {
  const s = toLocal(appt.startAt);
  return s.isValid ? s.toFormat("cccc d 'de' LLLL yyyy") : appt.startAt;
}

function isUpcoming(appt: AppointmentRecord): boolean {
  const now = DateTime.now().setZone(env.studioTimeZone);
  const start = toLocal(appt.startAt);
  if (!start.isValid) return false;
  return (appt.status === 'PENDING_PAYMENT' || appt.status === 'CONFIRMED') && start >= now;
}

function isHistory(appt: AppointmentRecord): boolean {
  if (appt.status === 'COMPLETED' || appt.status === 'CANCELLED' || appt.status === 'EXPIRED') return true;
  const now = DateTime.now().setZone(env.studioTimeZone);
  const start = toLocal(appt.startAt);
  return start.isValid ? start < now : false;
}

function canCancel(appt: AppointmentRecord): boolean {
  if (appt.status !== 'PENDING_PAYMENT' && appt.status !== 'CONFIRMED') return false;
  const start = toLocal(appt.startAt);
  const now = DateTime.now().setZone(env.studioTimeZone);
  return start.isValid && start > now;
}

export default function ClientAppointmentsScreen() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<AppointmentRecord | null>(null);

  const appointmentsQuery = useQuery({
    queryKey: ['my-appointments'],
    queryFn: getMyAppointments,
  });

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

  useEffect(() => {
    const data = appointmentsQuery.data ?? [];
    void syncAppointmentReminders(data, 'client');
  }, [appointmentsQuery.data]);

  // Fase 4.7: avisos (cita confirmada / comprobante rechazado)
  const notices = useClientNotices();
  const refetchAppointments = appointmentsQuery.refetch;
  const refreshNotices = notices.refresh;
  // Al entrar a la pestaña: citas y avisos al día
  useFocusEffect(
    useCallback(() => {
      void refetchAppointments();
      refreshNotices();
    }, [refetchAppointments, refreshNotices]),
  );

  // ?open=<id> (aviso o notificación tocada): abre el detalle de esa cita una vez
  const { open } = useLocalSearchParams<{ open?: string }>();
  const [handledOpen, setHandledOpen] = useState<string | undefined>(undefined);
  if (!open && handledOpen) setHandledOpen(undefined);
  if (open && open !== handledOpen && appointmentsQuery.data) {
    setHandledOpen(open);
    const found = appointmentsQuery.data.find((a) => a.id === open);
    if (found) setSelected(found);
  }
  useEffect(() => {
    if (open && open === handledOpen) router.setParams({ open: undefined } as never);
  }, [open, handledOpen]);

  // Abrir la cita marca su aviso como visto (en la BD): no se repite
  const markSeen = notices.markSeen;
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId) markSeen(selectedId);
  }, [selectedId, markSeen]);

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

  const appointments = appointmentsQuery.data ?? [];

  const upcoming = useMemo(
    () => appointments.filter(isUpcoming).sort((a, b) => a.startAt.localeCompare(b.startAt)),
    [appointments],
  );

  const history = useMemo(
    () => appointments.filter(isHistory).sort((a, b) => b.startAt.localeCompare(a.startAt)),
    [appointments],
  );

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      cancelMyAppointment(
        id,
        'Cancelada por la clienta desde la app (política: el depósito no es reembolsable fuera de plazo).',
      ),
    onSuccess: async () => {
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      Alert.alert('Cita cancelada', 'Tu cita fue cancelada y el turno quedó disponible nuevamente.');
    },
    onError: (e: any) => {
      Alert.alert('No se pudo cancelar', e?.message || 'Intenta nuevamente.');
    },
  });

  const onCancelPress = (appt: AppointmentRecord) => {
    Alert.alert(
      'Cancelar cita',
      'Si cancelas esta cita, el turno se liberará automáticamente en la agenda.\n\nAviso de política: el depósito de $5.00 no es reembolsable fuera de plazo.',
      [
        { text: 'No, volver', style: 'cancel' },
        {
          text: 'Sí, cancelar cita',
          style: 'destructive',
          onPress: () => cancelMutation.mutate(appt.id),
        },
      ],
    );
  };

  const openPayment = (id: string) => {
    setSelected(null);
    router.push({ pathname: '/(client)/payment/[id]', params: { id } } as never);
  };

  const renderCard = (appt: AppointmentRecord) => {
    const sc = statusColors(appt.status);
    return (
      <Pressable key={appt.id} style={styles.apptCard} onPress={() => setSelected(appt)}>
        <View style={styles.apptHeader}>
          <View style={{ flex: 1, gap: 2 }}>
            {notices.hasUnseen(appt.id) && <Text style={styles.newBadge}>● Novedad</Text>}
            <Text style={styles.serviceName}>{appt.serviceName}</Text>
            <Text style={styles.metaText}>{formatDateShort(appt)} · {formatShift(appt)}</Text>
            {!!paymentNote(appt) && <Text style={styles.paymentNote}>{paymentNote(appt)}</Text>}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: sc.bg, borderColor: sc.border }]}>
            <Text style={[styles.statusBadgeText, { color: sc.text }]}>{statusLabel(appt.status)}</Text>
          </View>
        </View>
        <View style={styles.apptFooter}>
          <Text style={styles.amount}>{formatMoney(appt.priceTotal)}</Text>
          {canPay(appt) ? (
            <Pressable onPress={() => openPayment(appt.id)}>
              <Text style={[styles.viewDetail, { color: colors.gold }]}>Pagar anticipo ›</Text>
            </Pressable>
          ) : (
            <Text style={styles.viewDetail}>Ver detalle</Text>
          )}
        </View>
      </Pressable>
    );
  };

  const selectedDetail = selected
    ? {
        lengthLabel: lengthLabelMap.get(selected.length) || selected.length,
        effectNames: (selected.effectIds || []).map((id) => effectNameMap.get(id)).filter(Boolean) as string[],
      }
    : null;

  return (
    <>
      <Screen
        refreshControl={
          <RefreshControl
            refreshing={appointmentsQuery.isRefetching}
            onRefresh={() => void appointmentsQuery.refetch()}
            tintColor={colors.gold}
          />
        }
      >
        <View style={styles.hero}>
          <Text style={[styles.eyebrow, centerText]}>Nb_nails · Mis citas</Text>
          <Text style={[styles.title, centerText]}>Seguimiento de citas</Text>
          <Text style={[styles.subtitle, centerText]}>Consulta tus próximas citas e historial, con detalle y estado actualizado.</Text>
        </View>

        {appointmentsQuery.isLoading ? (
          <View style={styles.stateCard}><Text style={styles.helper}>Cargando tus citas…</Text></View>
        ) : appointmentsQuery.isError ? (
          <View style={styles.stateCard}>
            <Text style={styles.error}>No se pudieron cargar tus citas.</Text>
            <Button title="Reintentar" variant="secondary" onPress={() => void appointmentsQuery.refetch()} />
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Próximas citas</Text>
            {upcoming.length === 0 ? (
              <View style={styles.stateCard}><Text style={[styles.helper, { textAlign: 'center' }]}>No tienes citas próximas.</Text></View>
            ) : (
              <View style={styles.list}>{upcoming.map(renderCard)}</View>
            )}

            <Text style={styles.sectionTitle}>Historial de citas</Text>
            {history.length === 0 ? (
              <View style={[styles.stateCard, { marginBottom: spacing.xl }]}><Text style={[styles.helper, { textAlign: 'center' }]}>Aún no tienes historial de citas.</Text></View>
            ) : (
              <View style={[styles.list, { marginBottom: spacing.xl }]}>{history.map(renderCard)}</View>
            )}
          </>
        )}
      </Screen>

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView contentContainerStyle={{ gap: spacing.md }}>
              {selected && (
                <>
                  <View style={styles.modalHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalTitle}>Detalle de cita</Text>
                      <Text style={styles.modalSub}>{selected.serviceName}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: statusColors(selected.status).bg, borderColor: statusColors(selected.status).border }]}>
                      <Text style={[styles.statusBadgeText, { color: statusColors(selected.status).text }]}>{statusLabel(selected.status)}</Text>
                    </View>
                  </View>

                  <View style={styles.infoBox}>
                    <InfoRow label="Fecha" value={formatDateLong(selected)} />
                    <InfoRow label="Horario" value={formatShift(selected)} />
                    {selected.items && selected.items.length > 0 ? (
                      selected.items.map((item) => {
                        const effects = item.effectIds.map((id) => effectNameMap.get(id)).filter(Boolean).join(', ');
                        const detail = [
                          AREA_LABELS[item.area],
                          item.length ? lengthLabelMap.get(item.length) || item.length : null,
                          effects || null,
                          item.includeRemoval ? 'con retiro' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <View key={item.serviceId}>
                            <View style={styles.itemRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.itemName}>{item.serviceName}</Text>
                                <Text style={styles.metaText}>{detail}</Text>
                              </View>
                              <Text style={styles.itemPrice}>{formatMoney(item.price)}</Text>
                            </View>
                            {item.id && canEditDesign(selected) ? (
                              <DesignItemEditor
                                key={`${selected.id}-${item.id}`}
                                appt={selected}
                                item={item}
                                onUpdated={(updated) => {
                                  setSelected(updated);
                                  void queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
                                }}
                              />
                            ) : (
                              <DesignReadOnly item={item} />
                            )}
                          </View>
                        );
                      })
                    ) : (
                      <>
                        <InfoRow label="Servicio / sistema" value={selected.serviceName} />
                        <InfoRow label="Largo" value={selectedDetail?.lengthLabel || selected.length} />
                        <InfoRow
                          label="Efectos / adicionales"
                          value={
                            selectedDetail && selectedDetail.effectNames.length > 0
                              ? selectedDetail.effectNames.join(', ')
                              : (selected.effectIds?.length ? `${selected.effectIds.length} adicional(es)` : 'Ninguno')
                          }
                        />
                        <InfoRow label="Retiro" value={selected.includeRemoval ? 'Incluye retiro' : 'Sin retiro'} />
                      </>
                    )}
                    <InfoRow label="Monto total" value={formatMoney(selected.priceTotal)} strong />
                  </View>

                  {canPay(selected) && (
                    <Button title="Pagar anticipo y subir comprobante" onPress={() => openPayment(selected.id)} />
                  )}

                  {hasSalonLocation(selected.salonLocation) ? (
                    <SalonLocationCard
                      loc={selected.salonLocation}
                      note={
                        selected.status === 'PENDING_PAYMENT'
                          ? 'Recibimos tu comprobante. Esta es la ubicación para tu cita.'
                          : 'Depósito validado. Esta es la ubicación para tu cita.'
                      }
                    />
                  ) : null}

                  {selected.status === 'COMPLETED' && (
                    <View style={styles.workBox}>
                      <Text style={styles.workTitle}>Registro del trabajo realizado</Text>
                      <Text style={styles.workText}>Turno atendido: {selected.attendedShift || formatShift(selected)}</Text>
                      <Text style={styles.workText}>Detalle: {selected.workNotes?.trim() || 'Sin notas registradas.'}</Text>
                    </View>
                  )}

                  {canCancel(selected) && (
                    <View style={styles.cancelBox}>
                      <Text style={styles.cancelTitle}>Cancelar cita</Text>
                      <Text style={styles.helper}>
                        Puedes cancelar esta cita antes de la hora de inicio. Al cancelar, el turno se libera en la agenda.
                        {'\n'}Aviso: el depósito de $5.00 no es reembolsable fuera de plazo.
                      </Text>
                      <Button
                        title={cancelMutation.isPending ? 'Cancelando...' : 'Cancelar cita'}
                        variant="danger"
                        onPress={() => onCancelPress(selected)}
                        loading={cancelMutation.isPending}
                      />
                    </View>
                  )}

                  <Button title="Cerrar" variant="secondary" onPress={() => setSelected(null)} />
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function InfoRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, strong && styles.infoValueStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  eyebrow: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.textMuted },
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, color: colors.cacao, marginTop: 2 },
  subtitle: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, marginTop: 4, lineHeight: typography.lineHeight.sm },
  sectionTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  list: { gap: spacing.sm, marginBottom: spacing.lg },
  stateCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: typography.lineHeight.sm },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark, lineHeight: typography.lineHeight.sm },
  apptCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  apptHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  serviceName: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  metaText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted },
  apptFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  amount: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.gold },
  viewDetail: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  newBadge: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.xs, color: colors.gold },
  paymentNote: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.xs, color: '#8A4B12' },
  itemRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  itemName: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  itemPrice: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1 },
  statusBadgeText: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.xxs, lineHeight: typography.lineHeight.xxs, textAlign: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '88%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  modalTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao },
  modalSub: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  infoBox: {
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: 8,
  },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  infoLabel: { flex: 1, fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted },
  infoValue: { flex: 1, fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.cacao, textAlign: 'right' },
  infoValueStrong: { fontFamily: typography.fontFamily.sansBold, color: colors.gold },
  locationCard: {
    backgroundColor: '#F8F3EC',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.gold,
    gap: spacing.sm,
  },
  locationTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.lg, color: colors.cacao },
  locationLabel: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.xs, color: colors.cacao },
  locationText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, lineHeight: typography.lineHeight.sm },
  rowBtns: { flexDirection: 'row', gap: spacing.sm },
  workBox: {
    backgroundColor: '#EEF3FF',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#B8C7F0',
    gap: 4,
  },
  workTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: '#2F4DA3' },
  workText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, lineHeight: typography.lineHeight.sm },
  cancelBox: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E6B17E',
    gap: spacing.sm,
  },
  cancelTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
});

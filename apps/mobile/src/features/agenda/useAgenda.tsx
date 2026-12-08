import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Linking, Modal, ScrollView, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import {
  approveAppointment,
  completeAppointmentWork,
  getStaffAppointments,
  getStudioConfig,
  rejectAppointment,
} from '@/features/booking/api';
import type { AppointmentRecord } from '@/features/booking/types';
import { getEffects, getLengths } from '@/features/catalog/api';
import { syncAppointmentReminders } from '@/lib/appointmentNotifications';
import { spacing } from '@/theme/theme';
import { formatDateLine, formatShift } from './format';
import { agendaStyles as styles } from './styles';

export const STAFF_APPOINTMENTS_KEY = ['staff', 'appointments'] as const;

/** Datos de la agenda: citas del staff, configuración del estudio y nombres del catálogo. Comparten caché entre pantallas. */
export function useAgendaData() {
  const appointmentsQuery = useQuery({ queryKey: STAFF_APPOINTMENTS_KEY, queryFn: () => getStaffAppointments() });
  const studioQuery = useQuery({ queryKey: ['studio-config', 'staff'], queryFn: getStudioConfig, staleTime: 60_000 });
  const lengthsQuery = useQuery({ queryKey: ['catalog', 'lengths'], queryFn: getLengths, staleTime: 5 * 60_000 });
  const effectsQuery = useQuery({ queryKey: ['catalog', 'effects'], queryFn: getEffects, staleTime: 5 * 60_000 });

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

  return { appointmentsQuery, studioQuery, appointments, lengthLabelMap, effectNameMap };
}

/** Recordatorios locales de las citas del staff (se llama una sola vez, en la pestaña Agenda). */
export function useStaffReminderSync(appointments: AppointmentRecord[]) {
  useEffect(() => {
    void syncAppointmentReminders(appointments, 'staff');
  }, [appointments]);
}

export type AgendaActions = {
  confirmReview: (appt: AppointmentRecord, action: 'approve' | 'reject') => void;
  openComplete: (appt: AppointmentRecord) => void;
  openVoucher: (appt: AppointmentRecord) => void;
  openWhatsAppReminder: (appt: AppointmentRecord) => Promise<void>;
  reviewPending: boolean;
};

/** Acciones sobre una cita (aprobar/rechazar, registrar trabajo, WhatsApp) y sus ventanas. Renderiza `modals` en la pantalla. */
export function useAgendaActions(): { actions: AgendaActions; modals: React.ReactNode } {
  const queryClient = useQueryClient();
  const [selectedAppt, setSelectedAppt] = useState<AppointmentRecord | null>(null);
  const [workNotes, setWorkNotes] = useState('');
  const [attendedShift, setAttendedShift] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [voucherAppt, setVoucherAppt] = useState<AppointmentRecord | null>(null);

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
        queryClient.invalidateQueries({ queryKey: STAFF_APPOINTMENTS_KEY }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'clients'] }),
      ]);
      Alert.alert('Trabajo registrado', 'La cita fue marcada como atendida correctamente.');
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
      await queryClient.invalidateQueries({ queryKey: STAFF_APPOINTMENTS_KEY });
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

  const modals = (
    <>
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
                  <Text style={styles.modalSummaryText}>
                    {formatDateLine(selectedAppt)} · {formatShift(selectedAppt)}
                  </Text>
                </View>
              )}
              <Input label="Turno atendido" value={attendedShift} onChangeText={setAttendedShift} placeholder="Ej. 08:00 - 11:00" />
              <Input
                label="Detalle del trabajo realizado"
                value={workNotes}
                onChangeText={setWorkNotes}
                placeholder="Describe el servicio aplicado, detalles del trabajo realizado, observaciones, etc."
                multiline
              />
              {!!formError && <Text style={styles.error}>{formError}</Text>}
              <View style={styles.modalActions}>
                <Button
                  title="Cancelar"
                  variant="ghost"
                  onPress={() => setSelectedAppt(null)}
                  disabled={completeMutation.isPending}
                  style={{ flex: 1 }}
                />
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
                    <Button
                      title="Rechazar"
                      variant="ghost"
                      onPress={() => confirmReview(voucherAppt, 'reject')}
                      disabled={reviewMutation.isPending}
                      style={{ flex: 1 }}
                    />
                    <Button
                      title="Aprobar"
                      onPress={() => confirmReview(voucherAppt, 'approve')}
                      loading={reviewMutation.isPending}
                      style={{ flex: 1 }}
                    />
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

  return {
    actions: {
      confirmReview,
      openComplete,
      openVoucher: setVoucherAppt,
      openWhatsAppReminder,
      reviewPending: reviewMutation.isPending,
    },
    modals,
  };
}

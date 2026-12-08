import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { getAppointment, getStudioConfig, uploadVoucher } from '@/features/booking/api';
import type { AppointmentRecord, BankAccountRecord, StudioConfigRecord } from '@/features/booking/types';
import { Row, endRange, toStudio, ui } from '@/features/cart/ui';
import { ApiError } from '@/api/client';
import { formatMoney } from '@/lib/format';
import { DesignUploadBanner } from '@/features/design/DesignUploadContext';
import { goToClientTab, goToMyAppointments, useAndroidBack } from '@/lib/navigation';
import { colors, radius, spacing, typography } from '@/theme/theme';

const LEGACY_WINDOW_MS = 15 * 60_000;

function deadlineOf(appt: AppointmentRecord): number {
  if (appt.paymentDeadline) return new Date(appt.paymentDeadline).getTime();
  return new Date(appt.createdAt).getTime() + LEGACY_WINDOW_MS;
}

function activeAccounts(cfg?: StudioConfigRecord): BankAccountRecord[] {
  if (!cfg) return [];
  const list = (cfg.accounts ?? []).filter((a) => a.active !== false && a.accountNumber);
  if (list.length > 0) return list;
  return cfg.accountNumber
    ? [{ bankName: cfg.bankName, accountType: cfg.accountType, accountNumber: cfg.accountNumber, accountHolder: cfg.accountHolder, idNumber: cfg.idNumber, email: cfg.recipientEmail }]
    : [];
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

async function copy(label: string, value: string) {
  await Clipboard.setStringAsync(value);
  Alert.alert('Copiado', `${label} copiado al portapapeles.`);
}

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  // La cita ya existe: el botón atrás de Android lleva a Mis citas, donde sigue "Pagar anticipo".
  useAndroidBack(goToMyAppointments);
  const apptQuery = useQuery({ queryKey: ['appointment', id], queryFn: () => getAppointment(String(id)), staleTime: 0 });
  const studioQuery = useQuery({ queryKey: ['studio-config'], queryFn: getStudioConfig, staleTime: 60_000 });

  const [voucher, setVoucher] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const appt = apptQuery.data;
  const waiting = appt?.status === 'PENDING_PAYMENT' && !appt.voucherUploadedAt;
  const now = useNow(Boolean(waiting));
  const remainingMs = appt ? deadlineOf(appt) - now : 0;
  const timeUp = Boolean(waiting) && remainingMs <= 0;

  // Al vencer el plazo, se relee la cita para mostrar el estado real (EXPIRED) que decide el servidor.
  useEffect(() => {
    if (timeUp) void apptQuery.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp]);

  // Si ya tiene comprobante (o se confirmó), esta pantalla no aplica.
  useEffect(() => {
    if (appt && appt.voucherUploadedAt && (appt.status === 'PENDING_PAYMENT' || appt.status === 'CONFIRMED')) {
      router.replace({ pathname: '/(client)/booking-success/[id]', params: { id: appt.id } } as never);
    }
  }, [appt]);

  const pick = async (source: 'library' | 'camera') => {
    setError(null);
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permiso requerido', 'Necesitamos acceso para adjuntar el comprobante.');
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, base64: true };
    const result =
      source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return;
    if (!asset.base64) {
      setError('No se pudo leer la imagen. Prueba con otra foto.');
      return;
    }
    setVoucher(`data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`);
  };

  const send = async () => {
    if (!voucher || !appt) return;
    setUploading(true);
    setError(null);
    try {
      const updated = await uploadVoucher(appt.id, { voucherData: voucher });
      queryClient.setQueryData(['appointment', appt.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      router.replace({ pathname: '/(client)/booking-success/[id]', params: { id: appt.id } } as never);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) void apptQuery.refetch();
      setError(e instanceof ApiError ? e.message : 'No se pudo subir el comprobante.');
    } finally {
      setUploading(false);
    }
  };

  if (apptQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <View style={ui.center}>
          <ActivityIndicator color={colors.gold} />
        </View>
      </Screen>
    );
  }

  if (!appt) {
    return (
      <Screen scroll={false}>
        <View style={ui.card}>
          <Text style={ui.error}>No encontramos esta cita.</Text>
          <Button title="Ver mis citas" onPress={goToMyAppointments} />
        </View>
      </Screen>
    );
  }

  if (appt.status !== 'PENDING_PAYMENT' || timeUp) {
    const expired = appt.status === 'EXPIRED' || timeUp;
    return (
      <Screen scroll={false}>
        <View style={[ui.card, { gap: spacing.md }]}>
          <Text style={ui.sectionTitle}>{expired ? 'Se terminó el tiempo para pagar' : 'Esta cita ya no admite pagos'}</Text>
          <Text style={ui.text}>
            {expired
              ? 'No recibimos el comprobante a tiempo y el horario se liberó. Puedes reservar de nuevo cuando quieras.'
              : 'Revisa el estado en Mis citas.'}
          </Text>
          <Button title="Volver al catálogo" onPress={() => goToClientTab('catalog')} />
          <Button title="Ver mis citas" variant="secondary" onPress={goToMyAppointments} />
        </View>
      </Screen>
    );
  }

  const deposit = Number(studioQuery.data?.depositAmount) > 0 ? Number(studioQuery.data?.depositAmount) : 5;
  const accounts = activeAccounts(studioQuery.data);
  const mm = Math.floor(remainingMs / 60_000);
  const ss = Math.floor((remainingMs % 60_000) / 1000);
  const urgent = remainingMs < 3 * 60_000;
  const start = toStudio(appt.startAt);
  const durMin = appt.durationMinMin ?? appt.durationMin;
  const durMax = appt.durationMaxMin ?? appt.durationMin;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen>
        <View style={[styles.timer, urgent && styles.timerUrgent]}>
          <Text style={styles.timerLabel}>Tiempo para subir el comprobante</Text>
          <Text style={[styles.timerValue, urgent && { color: colors.dangerDark }]}>
            {String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}
          </Text>
          <Text style={ui.helper}>Tu horario está apartado hasta entonces.</Text>
        </View>

        <DesignUploadBanner appointmentId={appt.id} />

        <View style={[ui.card, { marginBottom: spacing.md }]}>
          <Text style={ui.cardTitle}>{appt.serviceName}</Text>
          <Row label="Fecha" value={start.toFormat("cccc d 'de' LLLL")} />
          <Row label="Inicio" value={start.toFormat('HH:mm')} />
          <Row label="Salida aproximada" value={endRange(appt.startAt, durMin, durMax)} />
          <Row label="Total de servicios" value={formatMoney(appt.priceTotal)} />
          <View style={ui.divider} />
          <View style={ui.row}>
            <Text style={[ui.rowLabel, ui.rowLabelStrong]}>Anticipo a transferir</Text>
            <Pressable onPress={() => void copy('Monto', deposit.toFixed(2))}>
              <Text style={[ui.price, styles.copyable]}>{formatMoney(deposit)} ⧉</Text>
            </Pressable>
          </View>
        </View>

        <Text style={[ui.sectionTitle, { marginBottom: spacing.sm }]}>Transfiere a</Text>
        {accounts.length === 0 && <Text style={ui.helper}>El estudio aún no configuró sus cuentas. Escríbenos por WhatsApp.</Text>}
        <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
          {accounts.map((a, i) => (
            <View key={a.id ?? `${a.accountNumber}-${i}`} style={ui.card}>
              <Text style={ui.cardTitle}>
                {a.bankName} · {a.accountType}
              </Text>
              <CopyRow label="Número de cuenta" value={a.accountNumber} />
              <CopyRow label="Titular" value={a.accountHolder} />
              {!!a.idNumber && <CopyRow label="Cédula / RUC" value={a.idNumber} />}
              {!!a.email && <CopyRow label="Correo" value={a.email} />}
            </View>
          ))}
        </View>

        <Text style={[ui.sectionTitle, { marginBottom: spacing.sm }]}>Comprobante</Text>
        <View style={[ui.card, { marginBottom: spacing.xl }]}>
          <Text style={ui.helper}>Sube la captura de la transferencia donde se vean el monto y la cuenta de destino.</Text>
          {voucher ? <Image source={{ uri: voucher }} style={styles.preview} resizeMode="contain" /> : null}
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title={voucher ? 'Cambiar imagen' : 'Elegir de la galería'} variant="secondary" onPress={() => void pick('library')} style={{ flex: 1 }} />
            <Button title="Tomar foto" variant="secondary" onPress={() => void pick('camera')} style={{ flex: 1 }} />
          </View>
          {!!error && <Text style={ui.error}>{error}</Text>}
        </View>
      </Screen>

      <View style={ui.bottomBar}>
        <Button
          title={uploading ? 'Revisando comprobante…' : 'Enviar comprobante'}
          onPress={send}
          loading={uploading}
          disabled={!voucher}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <Pressable onPress={() => void copy(label, value)} style={styles.copyRow}>
      <View style={{ flex: 1 }}>
        <Text style={ui.helper}>{label}</Text>
        <Text style={styles.copyValue}>{value}</Text>
      </View>
      <Text style={styles.copyAction}>Copiar</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  timer: {
    alignItems: 'center',
    gap: 2,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.borderGold,
  },
  timerUrgent: { backgroundColor: '#FDECEA', borderColor: colors.danger },
  timerLabel: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  timerValue: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.display, lineHeight: typography.lineHeight.display, color: colors.cacao, letterSpacing: 2, textAlign: 'center' },
  copyable: { textDecorationLine: 'underline' },
  copyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderGoldSoft,
  },
  copyValue: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.md, color: colors.cacao },
  copyAction: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.gold },
  preview: { width: '100%', height: 260, borderRadius: radius.md, backgroundColor: colors.nude },
});

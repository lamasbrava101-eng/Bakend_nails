import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { createAppointment, getAvailability, getStudioConfig, uploadVoucher } from '@/features/booking/api';
import type { AppointmentRecord, AvailabilityBlock, AvailabilityResponse, StudioConfigRecord } from '@/features/booking/types';
import { syncAppointmentReminders } from '@/lib/appointmentNotifications';
import { formatDuration, formatMoney } from '@/lib/format';
import { goToClientTab } from '@/lib/navigation';
import { env } from '@/config/env';
import { colors, radius, shadow, spacing, typography, cardStyle, centerText } from '@/theme/theme';
import { ApiError } from '@/api/client';

type Step = 'slot' | 'transfer' | 'details' | 'success';

const DEFAULT_STUDIO: StudioConfigRecord = {
  depositAmount: 5,
  recipientIdNumber: '',
  recipientEmail: '',
  bankName: 'Banco (configurar)',
  accountHolder: 'NailStudio',
  accountNumber: '0000000000',
  accountType: 'Ahorros',
  idNumber: '0000000000',
  instructions: 'Transfiere el depósito y sube tu comprobante para validar tu reserva.',
  accounts: [],
  shifts: [
    { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
    { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
    { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
    { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
  ],
  workingDays: [1, 2, 3, 4, 5, 6],
  blockedDates: [],
  blockedSlots: [],
  brandName: 'Nb_nails',
  homeWelcomeTitle: 'Bienvenida a tu espacio',
  homeWelcomeSubtitle: 'Desde aquí podrás explorar el catálogo, cotizar tu servicio y reservar tu cita.',
  profileDescription: 'Gestiona tu información personal y cuida tu bienestar en cada cita.',
  healthNotice: 'Por tu seguridad y bienestar, indícanos si presentas alergias.',
  punctualityPolicy: 'Si llegas más de 10 minutos atrasada a tu cita, perderás tu turno y el depósito no es reembolsable.',
  contactInfo: '',
  exactAddress: '',
  arrivalReference: '',
  mapsUrl: '',
};

function parseEffectIds(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function formatDateLabel(dateStr: string): string {
  const dt = DateTime.fromISO(dateStr, { zone: env.studioTimeZone });
  if (!dt.isValid) return dateStr;
  return dt.setLocale('es').toFormat('ccc d LLL');
}

function blockLabel(block: AvailabilityBlock): string {
  if (block.label) return block.label;
  return `${block.start} - ${block.end}`;
}

export default function BookingScreen() {
  const params = useLocalSearchParams<{
    serviceId?: string;
    serviceName?: string;
    length?: string;
    effectIds?: string;
    includeRemoval?: string;
    durationMin?: string;
    priceTotal?: string;
  }>();
  const { user } = useAuth();

  const serviceId = typeof params.serviceId === 'string' ? params.serviceId : '';
  const serviceName = typeof params.serviceName === 'string' ? params.serviceName : 'Servicio';
  const length = (typeof params.length === 'string' ? params.length : 'M') as 'S' | 'M' | 'L' | 'XL';
  const effectIds = useMemo(() => parseEffectIds(params.effectIds), [params.effectIds]);
  const includeRemoval = params.includeRemoval === '1' || params.includeRemoval === 'true';
  const durationMin = Number(params.durationMin ?? 0);
  const priceTotal = Number(params.priceTotal ?? 0);

  const [step, setStep] = useState<Step>('slot');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    DateTime.now().setZone(env.studioTimeZone).toISODate() ?? new Date().toISOString().slice(0, 10),
  );
  const [blocks, setBlocks] = useState<AvailabilityBlock[]>([]);
  const [dayBlocked, setDayBlocked] = useState(false);
  const [dayBlockedMessage, setDayBlockedMessage] = useState<string>('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState<AvailabilityBlock | null>(null);
  const [studio, setStudio] = useState<StudioConfigRecord>(DEFAULT_STUDIO);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [voucherData, setVoucherData] = useState<string | null>(null);
  const [voucherName, setVoucherName] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<AppointmentRecord | null>(null);

  useEffect(() => {
    const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
    setClientName(fullName || '');
    setClientEmail(user?.email ?? '');
    setClientPhone(user?.phone ?? '');
  }, [user]);

  const studioQuery = useQuery({
    queryKey: ['studio-config'],
    queryFn: getStudioConfig,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (studioQuery.data) setStudio(studioQuery.data);
  }, [studioQuery.data]);

  const dateOptions = useMemo(() => {
    const start = DateTime.now().setZone(env.studioTimeZone).startOf('day');
    return Array.from({ length: 14 }, (_, i) => start.plus({ days: i }).toISODate()!).filter(Boolean);
  }, []);

  useEffect(() => {
    if (!serviceId) return;
    let cancelled = false;
    (async () => {
      setLoadingSlots(true);
      setError(null);
      setBlocks([]);
      setSelectedBlock(null);
      setDayBlocked(false);
      setDayBlockedMessage('');
      try {
        const data: AvailabilityResponse = await getAvailability(selectedDate);
        if (!cancelled) {
          setBlocks(data?.blocks ?? []);
          setDayBlocked(Boolean(data?.dayBlocked));
          setDayBlockedMessage(data?.message || (data?.dayBlocked ? 'No hay atención disponible en esta fecha' : ''));
          if (data?.dayBlocked) setSelectedBlock(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof ApiError ? e.message : 'No se pudo cargar la disponibilidad.');
      } finally {
        if (!cancelled) setLoadingSlots(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, serviceId]);

  const pickVoucher = async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permiso requerido', 'Necesitamos acceso a tus imágenes para subir el comprobante.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.7,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (asset.base64) {
      const mime = asset.mimeType || 'image/jpeg';
      setVoucherData(`data:${mime};base64,${asset.base64}`);
      setVoucherName(asset.fileName || 'comprobante.jpg');
    } else if (asset.uri) {
      setVoucherData(asset.uri);
      setVoucherName(asset.fileName || 'comprobante');
    }
  };

  const deposit = Number(studio.depositAmount) > 0 ? Number(studio.depositAmount) : 5;
  const pendingBalance = Math.max(0, priceTotal - deposit);
  const punctualityText = (studio.punctualityPolicy || DEFAULT_STUDIO.punctualityPolicy).trim() || DEFAULT_STUDIO.punctualityPolicy;

  const submit = async () => {
    if (dayBlocked) {
      setError('Este día no hay atención disponible. Por favor selecciona otra fecha.');
      return;
    }
    if (!selectedBlock || !selectedBlock.available || !selectedBlock.startAt) {
      setError('Selecciona un turno disponible.');
      return;
    }
    if (!clientName.trim() || !clientPhone.trim() || !clientEmail.trim()) {
      setError('Completa tu nombre, WhatsApp y correo.');
      return;
    }
    if (!voucherData) {
      setError('Debes adjuntar el comprobante de depósito para confirmar la reserva.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const appt = await createAppointment({
        ...(user?.id ? { clientId: user.id } : {}),
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        clientEmail: clientEmail.trim(),
        serviceId,
        length,
        effectIds,
        includeRemoval,
        startAt: selectedBlock.startAt,
        voucherData,
      });
      let finalAppt = appt;
      if (!appt.voucherUploadedAt && voucherData) {
        try {
          finalAppt = await uploadVoucher(appt.id, { voucherData });
        } catch (e) {
          if (e instanceof ApiError) throw e;
          throw e;
        }
      }
      setAppointment(finalAppt);
      if (finalAppt.status === 'CONFIRMED') {
        void syncAppointmentReminders([finalAppt], 'client');
      }
      setStep('success');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo crear la cita.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!serviceId || !durationMin || !Number.isFinite(priceTotal)) {
    return (
      <Screen scroll={false}>
        <View style={styles.centerBox}>
          <Text style={styles.error}>Faltan datos de la cotización para agendar.</Text>
          <Button title="Volver al catálogo" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.stepHeader}>
        <Text style={[styles.eyebrow, centerText]}>{studio.brandName || DEFAULT_STUDIO.brandName} · Reserva</Text>
        <Text style={[styles.title, centerText]}>{serviceName}</Text>
        <Text style={[styles.subtitle, centerText]}>
          Duración estimada del servicio: {formatDuration(durationMin)} · Total: {formatMoney(priceTotal)}
        </Text>
      </View>

      {step === 'slot' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>1. Fecha y turno</Text>
          <Text style={styles.helper}>Selecciona una fecha y un turno fijo. Verás claramente si está disponible u ocupado/no disponible.</Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.datesRow}>
            {dateOptions.map((d) => {
              const active = d === selectedDate;
              return (
                <Pressable key={d} onPress={() => setSelectedDate(d)} style={[styles.dateChip, active ? styles.chipActive : styles.chipInactive]}>
                  <Text style={[styles.chipText, active ? styles.chipTextActive : styles.chipTextInactive]}>{formatDateLabel(d)}</Text>
                  <Text style={[styles.chipSub, active ? styles.chipTextActive : styles.chipTextInactive]}>{d.slice(5)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={[styles.label, { marginTop: spacing.sm }]}>Turnos del día ({env.studioTimeZone})</Text>
          {loadingSlots && <Text style={styles.helper}>Cargando turnos…</Text>}

          {!loadingSlots && dayBlocked && (
            <View style={styles.dayBlockedBox}>
              <Text style={styles.dayBlockedTitle}>Fecha sin atención</Text>
              <Text style={styles.dayBlockedText}>
                {dayBlockedMessage || 'Este día no hay atención disponible. Por favor selecciona otra fecha.'}
              </Text>
              <Text style={styles.dayBlockedText}>Por favor selecciona otra fecha.</Text>
            </View>
          )}

          {!loadingSlots && !dayBlocked && blocks.length === 0 && <Text style={[styles.helper, { textAlign: 'center' }]}>No hay turnos configurados para esta fecha.</Text>}

          <View style={styles.blocksWrap}>
            {blocks.map((b) => {
              const selected = selectedBlock?.startAt === b.startAt && b.available;
              const disabled = dayBlocked || !b.available || !b.startAt;
              const statusLabelText = b.available ? 'Disponible' : (dayBlocked ? 'No disponible' : 'Ocupado');
              return (
                <Pressable
                  key={`${b.start}-${b.end}-${b.startAt || selectedDate}`}
                  onPress={() => {
                    if (!disabled && !dayBlocked) setSelectedBlock(b);
                  }}
                  disabled={disabled}
                  style={[
                    styles.blockCard,
                    b.available ? styles.blockAvailable : styles.blockOccupied,
                    selected && styles.blockSelected,
                    disabled && styles.blockDisabled,
                  ]}
                >
                  <View style={styles.blockTopRow}>
                    <Text style={[styles.blockTime, selected ? styles.blockTextSelected : b.available ? styles.blockTextAvailable : styles.blockTextOccupied]}>
                      {blockLabel(b)}
                    </Text>
                    <View style={[styles.statusBadge, b.available ? styles.statusAvailable : styles.statusOccupied]}>
                      <Text style={[styles.statusBadgeText, b.available ? styles.statusBadgeTextAvailable : styles.statusBadgeTextOccupied]}>
                        {statusLabelText}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.blockHint, selected ? styles.blockTextSelected : b.available ? styles.blockHintAvailable : styles.blockHintOccupied]}>
                    {dayBlocked ? 'Fecha no disponible para atención' : b.available ? 'Turno libre para agendar' : 'Este turno no está disponible'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.actionsRow}>
            <Button title="Cancelar" variant="ghost" onPress={() => router.back()} style={{ flex: 1 }} />
            <Button title="Continuar" onPress={() => setStep('transfer')} disabled={dayBlocked || !selectedBlock || !selectedBlock.available} style={{ flex: 1 }} />
          </View>
        </View>
      )}

      {step === 'transfer' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>2. Depósito de reserva ({formatMoney(deposit)})</Text>
          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Resumen</Text>
            <InfoRow label="Servicio" value={serviceName} />
            <InfoRow label="Fecha" value={selectedDate} />
            <InfoRow label="Turno" value={selectedBlock ? blockLabel(selectedBlock) : '-'} strong />
            <InfoRow label="Duración estimada" value={formatDuration(durationMin)} />
            <InfoRow label="Precio total" value={formatMoney(priceTotal)} />
            <InfoRow label="Depósito" value={formatMoney(deposit)} strong />
            <InfoRow label="Saldo pendiente" value={formatMoney(pendingBalance)} />
          </View>

          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Datos para transferencia (directa o interbancaria)</Text>
            <Text style={styles.noticeStrong}>Se aceptan transferencias directas o interbancarias desde cualquier banco.</Text>
            <InfoRow label="Cédula/RUC titular" value={studio.recipientIdNumber || studio.idNumber || '-'} />
            <InfoRow label="Correo titular/estudio" value={studio.recipientEmail || '-'} />

            {(studio.accounts && studio.accounts.length > 0 ? studio.accounts.filter((a) => a.active !== false) : [{
              bankName: studio.bankName,
              accountType: studio.accountType,
              accountNumber: studio.accountNumber,
              accountHolder: studio.accountHolder,
              idNumber: studio.idNumber || studio.recipientIdNumber,
              email: studio.recipientEmail,
              active: true,
            }]).map((acc, idx) => (
              <View key={`${acc.accountNumber}-${idx}`} style={styles.accountCard}>
                <Text style={styles.accountTitle}>Cuenta {idx + 1}</Text>
                <InfoRow label="Banco" value={acc.bankName || '-'} />
                <InfoRow label="Tipo de cuenta" value={acc.accountType || '-'} />
                <InfoRow label="Número de cuenta" value={acc.accountNumber || '-'} />
                <InfoRow label="Titular/Beneficiario" value={acc.accountHolder || '-'} />
                <InfoRow label="Cédula/RUC" value={acc.idNumber || studio.recipientIdNumber || '-'} />
                <InfoRow label="Correo" value={acc.email || studio.recipientEmail || '-'} />
              </View>
            ))}
            {!!studio.instructions && <Text style={styles.instructions}>{studio.instructions}</Text>}
          </View>

          <View style={styles.warningBox}>
            <Text style={styles.warningTitle}>Política de puntualidad</Text>
            <Text style={styles.warningText}>{punctualityText}</Text>
            <Text style={styles.warningText}>Depósito de referencia: {formatMoney(deposit)}.</Text>
          </View>

          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Ubicación del salón</Text>
            <Text style={styles.helper}>
              La ubicación exacta del salón se te enviará automáticamente una vez que tu comprobante de depósito sea verificado.
            </Text>
          </View>

          <Text style={styles.helper}>
            Tu cita se registrará como pendiente de pago. Debes subir el comprobante para validación automática y confirmación del estudio.
          </Text>

          <View style={styles.actionsRow}>
            <Button title="Atrás" variant="secondary" onPress={() => setStep('slot')} style={{ flex: 1 }} />
            <Button title="Ya realicé la transferencia" onPress={() => setStep('details')} style={{ flex: 1 }} />
          </View>
        </View>
      )}

      {step === 'details' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>3. Datos y comprobante</Text>
          <View style={styles.form}>
            <Input label="Nombre completo *" value={clientName} onChangeText={setClientName} />
            <Input label="WhatsApp / Teléfono *" value={clientPhone} onChangeText={setClientPhone} keyboardType="phone-pad" />
            <Input label="Correo *" value={clientEmail} onChangeText={setClientEmail} keyboardType="email-address" autoCapitalize="none" />

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Comprobante de depósito ({formatMoney(deposit)}) *</Text>
              <Button title={voucherName ? 'Cambiar comprobante' : 'Subir comprobante (imagen)'} variant="secondary" onPress={pickVoucher} />
              {voucherName ? (
                <Text style={styles.helper}>Archivo: {voucherName}</Text>
              ) : (
                <Text style={styles.helper}>
                  Es obligatorio adjuntar el comprobante para confirmar la reserva. Debe mostrar la transferencia por {formatMoney(deposit)} a nombre del titular/cuenta configurada.
                </Text>
              )}
              {voucherData ? <Image source={{ uri: voucherData }} style={styles.voucherPreview} resizeMode="cover" /> : null}
            </View>
          </View>

          {!!error && (
            <View style={styles.errorBox}>
              <Text style={styles.error}>{error}</Text>
              {error.includes('vuelve al catálogo') && (
                <Button title="Volver al catálogo" variant="secondary" onPress={() => goToClientTab('catalog')} />
              )}
            </View>
          )}

          <View style={styles.actionsRow}>
            <Button title="Atrás" variant="secondary" onPress={() => setStep('transfer')} style={{ flex: 1 }} />
            <Button title={submitting ? 'Enviando...' : 'Confirmar reserva'} onPress={submit} loading={submitting} disabled={!voucherData} style={{ flex: 1 }} />
          </View>
        </View>
      )}

      {step === 'success' && appointment && (
        <View style={styles.card}>
          <Text style={styles.successTitle}>¡Reserva registrada!</Text>
          <Text style={styles.helper}>Tu cita fue creada y el comprobante fue enviado para validación.</Text>
          <View style={styles.infoBox}>
            <InfoRow label="Servicio" value={appointment.serviceName} />
            <InfoRow
              label="Fecha y turno"
              value={`${DateTime.fromISO(appointment.startAt, { zone: 'utc' }).setZone(env.studioTimeZone).setLocale('es').toFormat("cccc d 'de' LLLL")} · ${DateTime.fromISO(appointment.startAt, { zone: 'utc' }).setZone(env.studioTimeZone).toFormat('HH:mm')} - ${DateTime.fromISO(appointment.endAt, { zone: 'utc' }).setZone(env.studioTimeZone).toFormat('HH:mm')}`}
            />
            <InfoRow label="Total" value={formatMoney(appointment.priceTotal)} />
            <InfoRow label="Depósito" value={formatMoney(deposit)} />
            <InfoRow label="Estado" value={statusLabel(appointment.status)} strong />
            <InfoRow label="Comprobante" value={appointment.voucherUploadedAt ? 'Enviado y validado/registrado' : 'Pendiente de envío'} />
          </View>

          {appointment.salonLocation ? (
            <View style={styles.locationCard}>
              <Text style={styles.locationTitle}>Ubicación del Salón</Text>
              <Text style={styles.locationSubtitle}>Tu depósito fue validado. Aquí tienes la ubicación exacta para tu cita.</Text>
              {!!appointment.salonLocation.exactAddress && (
                <View style={{ gap: 2 }}>
                  <Text style={styles.locationLabel}>Dirección exacta</Text>
                  <Text style={styles.locationText}>{appointment.salonLocation.exactAddress}</Text>
                </View>
              )}
              {!!appointment.salonLocation.arrivalReference && (
                <View style={{ gap: 2 }}>
                  <Text style={styles.locationLabel}>Referencia de llegada</Text>
                  <Text style={styles.locationText}>{appointment.salonLocation.arrivalReference}</Text>
                </View>
              )}
              <View style={styles.locationActions}>
                {!!appointment.salonLocation.mapsUrl && (
                  <Button
                    title="Abrir en Google Maps"
                    onPress={() => Linking.openURL(appointment.salonLocation!.mapsUrl)}
                    style={{ flex: 1 }}
                  />
                )}
                {!!appointment.salonLocation.exactAddress && (
                  <Button
                    title="Copiar dirección"
                    variant="secondary"
                    onPress={() => {
                      const text = `${appointment.salonLocation?.exactAddress || ''}${appointment.salonLocation?.arrivalReference ? `\nReferencia: ${appointment.salonLocation.arrivalReference}` : ''}${appointment.salonLocation?.mapsUrl ? `\nMaps: ${appointment.salonLocation.mapsUrl}` : ''}`.trim();
                      Alert.alert('Dirección del salón', text || 'Dirección no disponible.');
                    }}
                    style={{ flex: 1 }}
                  />
                )}
              </View>
              {!appointment.salonLocation.exactAddress && !appointment.salonLocation.arrivalReference && !appointment.salonLocation.mapsUrl && (
                <Text style={styles.helper}>La ubicación exacta será confirmada por el estudio.</Text>
              )}
            </View>
          ) : null}

          <View style={styles.warningBox}>
            <Text style={styles.warningTitle}>Política de puntualidad</Text>
            <Text style={styles.warningText}>{punctualityText}</Text>
            <Text style={styles.warningText}>Depósito de referencia: {formatMoney(deposit)}.</Text>
          </View>
          <Text style={styles.helper}>
            Estado inicial: pendiente de pago/confirmación según validación del estudio. Si no se confirma a tiempo, la reserva puede expirar según las reglas del sistema.
          </Text>
          <Button title="Volver al catálogo" onPress={() => goToClientTab('catalog')} />
        </View>
      )}
    </Screen>
  );
}

function statusLabel(status: AppointmentRecord['status']): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Pendiente de pago/confirmación';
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

function InfoRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, strong && styles.infoValueStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stepHeader: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  eyebrow: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
    marginTop: 2,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 4,
  },
  card: {
    ...cardStyle,
    gap: spacing.md,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao, textAlign: 'center', lineHeight: typography.lineHeight.md,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: typography.lineHeight.sm,
  },
  label: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  datesRow: {
    gap: 8,
    paddingVertical: 4,
  },
  dateChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    minWidth: 92,
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  chipInactive: {
    backgroundColor: colors.nude,
    borderColor: colors.borderGold,
  },
  chipText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
  },
  chipSub: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xxs,
    marginTop: 2,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  chipTextInactive: {
    color: colors.cacao,
  },
  blocksWrap: {
    gap: spacing.sm,
  },
  blockCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 6,
  },
  blockAvailable: {
    backgroundColor: colors.nude,
    borderColor: colors.borderGold,
  },
  blockOccupied: {
    backgroundColor: '#F3ECE8',
    borderColor: '#D8CFC8',
  },
  blockSelected: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  blockDisabled: {
    opacity: 0.95,
  },
  blockTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  blockTime: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
  },
  blockTextAvailable: {
    color: colors.cacao,
  },
  blockTextOccupied: {
    color: colors.textMuted,
  },
  blockTextSelected: {
    color: '#FFFFFF',
  },
  blockHint: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  blockHintAvailable: {
    color: colors.text,
  },
  blockHintOccupied: {
    color: colors.textMuted,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  statusAvailable: {
    backgroundColor: '#EAF6EE',
    borderColor: '#9FD3AE',
  },
  statusOccupied: {
    backgroundColor: '#F1E8E4',
    borderColor: '#CDB9AD',
  },
  statusBadgeText: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.xs,
  },
  statusBadgeTextAvailable: {
    color: '#1F6B3A',
  },
  statusBadgeTextOccupied: {
    color: '#6A4A3A',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  infoBox: {
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    gap: 6,
  },
  noticeStrong: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
    marginBottom: 4,
  },
  accountCard: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderGoldSoft,
    gap: 4,
  },
  accountTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
    marginBottom: 2,
  },
  warningBox: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E6B17E',
    gap: 4,
  },
  warningTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  warningText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  infoTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
    marginBottom: 2,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoLabel: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    flex: 1,
  },
  infoValue: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
    flex: 1,
    textAlign: 'right',
  },
  infoValueStrong: {
    fontFamily: typography.fontFamily.sansBold,
    color: colors.gold,
  },
  instructions: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 4,
    fontStyle: 'italic',
  },
  form: {
    gap: spacing.md,
  },
  voucherPreview: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.background,
  },
  error: {
    color: colors.dangerDark,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
  },
  errorBox: {
    gap: spacing.sm,
  },
  successTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  locationCard: {
    backgroundColor: '#F8F3EC',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.gold,
    gap: spacing.sm,
  },
  locationTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.lg,
    color: colors.cacao,
  },
  locationSubtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  locationLabel: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.xs,
    color: colors.cacao,
  },
  locationText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  locationActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: 2,
  },
  dayBlockedBox: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E6B17E',
    gap: 4,
  },
  dayBlockedTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  dayBlockedText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
});

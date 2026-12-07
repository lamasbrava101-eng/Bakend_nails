import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { getAppointment, getStudioConfig } from '@/features/booking/api';
import { AREA_LABELS } from '@/features/catalog/types';
import { SalonLocationCard, hasSalonLocation } from '@/features/location/SalonLocationCard';
import { Row, endRange, toStudio, ui } from '@/features/cart/ui';
import { formatMoney } from '@/lib/format';
import { DesignUploadBanner } from '@/features/design/DesignUploadContext';
import { goToClientTab, goToMyAppointments, useAndroidBack } from '@/lib/navigation';
import { colors, radius, spacing } from '@/theme/theme';

export default function BookingSuccessScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useAndroidBack(goToMyAppointments);
  const apptQuery = useQuery({ queryKey: ['appointment', id], queryFn: () => getAppointment(String(id)) });
  const studioQuery = useQuery({ queryKey: ['studio-config'], queryFn: getStudioConfig, staleTime: 60_000 });
  const appt = apptQuery.data;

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

  const start = toStudio(appt.startAt);
  const durMin = appt.durationMinMin ?? appt.durationMin;
  const durMax = appt.durationMaxMin ?? appt.durationMin;
  const deposit = Number(studioQuery.data?.depositAmount) > 0 ? Number(studioQuery.data?.depositAmount) : 5;
  const loc = appt.salonLocation;
  const confirmed = appt.status === 'CONFIRMED';

  return (
    <Screen>
      <View style={styles.hero}>
        <View style={styles.check}>
          <GoldIcon name="check" size={34} tone="plain" color="#FFFFFF" strokeWidth={2.6} />
        </View>
        <Text style={ui.title}>{confirmed ? '¡Cita confirmada!' : '¡Recibimos tu comprobante!'}</Text>
        <Text style={[ui.text, { textAlign: 'center' }]}>
          {confirmed
            ? 'Tu anticipo fue validado. Te esperamos.'
            : 'Tu horario quedó reservado. La manicurista revisará el comprobante y te avisaremos si hay algún problema.'}
        </Text>
      </View>

      <View style={[ui.card, { marginBottom: spacing.md }]}>
        <Text style={ui.cardTitle}>{start.toFormat("cccc d 'de' LLLL")}</Text>
        <Row label="Llegada" value={start.toFormat('HH:mm')} strong />
        <Row label="Salida aproximada" value={endRange(appt.startAt, durMin, durMax)} />
        <View style={ui.divider} />
        {(appt.items ?? []).map((item) => (
          <Row
            key={item.serviceId}
            label={`${item.serviceName} (${AREA_LABELS[item.area]}${item.length ? ` · ${item.length}` : ''})`}
            value={formatMoney(item.price)}
          />
        ))}
        <View style={ui.divider} />
        <Row label="Total" value={formatMoney(appt.priceTotal)} strong />
        <Row label="Anticipo enviado" value={`− ${formatMoney(deposit)}`} />
        <Row label="Saldo a pagar en el salón" value={formatMoney(Math.max(0, appt.priceTotal - deposit))} strong accent />
      </View>

      <DesignUploadBanner appointmentId={appt.id} />

      {hasSalonLocation(loc) ? <SalonLocationCard loc={loc} /> : null}

      {!!studioQuery.data?.punctualityPolicy && (
        <View style={[ui.card, { marginBottom: spacing.md, backgroundColor: colors.warningBg }]}>
          <Text style={ui.text}>{studioQuery.data.punctualityPolicy}</Text>
        </View>
      )}

      <View style={{ gap: spacing.sm, marginBottom: spacing.xl }}>
        <Button title="Ver mis citas" onPress={goToMyAppointments} />
        <Button title="Volver al catálogo" variant="secondary" onPress={() => goToClientTab('catalog')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
    marginBottom: spacing.md,
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  check: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.success,
  },
});

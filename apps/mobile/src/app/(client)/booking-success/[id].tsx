import React from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { getAppointment, getStudioConfig } from '@/features/booking/api';
import { AREA_LABELS } from '@/features/catalog/types';
import { Row, endRange, toStudio, ui } from '@/features/cart/ui';
import { formatMoney } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/theme/theme';

export default function BookingSuccessScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
          <Button title="Ver mis citas" onPress={() => router.replace('/(client)/(tabs)/appointments' as never)} />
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
        <Text style={styles.check}>✓</Text>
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

      {loc && (loc.exactAddress || loc.mapsUrl) ? (
        <View style={[ui.card, ui.cardAccent, { marginBottom: spacing.md }]}>
          <Text style={ui.cardTitle}>Ubicación del salón</Text>
          {!!loc.exactAddress && <Text style={ui.text}>{loc.exactAddress}</Text>}
          {!!loc.arrivalReference && <Text style={ui.helper}>Referencia: {loc.arrivalReference}</Text>}
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {!!loc.mapsUrl && (
              <Button title="Abrir en Maps" onPress={() => void Linking.openURL(loc.mapsUrl)} style={{ flex: 1 }} />
            )}
            {!!loc.exactAddress && (
              <Button
                title="Copiar dirección"
                variant="secondary"
                onPress={async () => {
                  await Clipboard.setStringAsync(loc.exactAddress);
                  Alert.alert('Copiado', 'Dirección copiada al portapapeles.');
                }}
                style={{ flex: 1 }}
              />
            )}
          </View>
          <Text style={ui.helper}>Solo tú ves esta dirección. Si tu comprobante es rechazado, se ocultará.</Text>
        </View>
      ) : null}

      {!!studioQuery.data?.punctualityPolicy && (
        <View style={[ui.card, { marginBottom: spacing.md, backgroundColor: colors.warningBg }]}>
          <Text style={ui.text}>{studioQuery.data.punctualityPolicy}</Text>
        </View>
      )}

      <View style={{ gap: spacing.sm, marginBottom: spacing.xl }}>
        <Button title="Ver mis citas" onPress={() => router.replace('/(client)/(tabs)/appointments' as never)} />
        <Button title="Volver al catálogo" variant="secondary" onPress={() => router.replace('/(client)/(tabs)/catalog' as never)} />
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
    textAlign: 'center',
    textAlignVertical: 'center',
    lineHeight: 64,
    fontSize: 32,
    color: '#FFFFFF',
    backgroundColor: colors.success,
    overflow: 'hidden',
    fontFamily: typography.fontFamily.sansBold,
  },
});

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { createCartAppointment, getStartTimes, getStudioConfig } from '@/features/booking/api';
import type { AvailabilityStart } from '@/features/booking/types';
import { toCartPayload, useCart } from '@/features/cart/CartContext';
import { useCartQuote } from '@/features/cart/useCartQuote';
import { designTasksFor, useDesignUploads } from '@/features/design/DesignUploadContext';
import { Chip, Row, endRange, formatRange, ui } from '@/features/cart/ui';
import { ApiError } from '@/api/client';
import { env } from '@/config/env';
import { formatMoney } from '@/lib/format';
import { goToClientTab } from '@/lib/navigation';
import { colors, spacing } from '@/theme/theme';

const DAYS_AHEAD = 14;

function groupOf(start: string): 'Mañana' | 'Tarde' | 'Noche' {
  const h = Number(start.slice(0, 2));
  if (h < 12) return 'Mañana';
  if (h < 17) return 'Tarde';
  return 'Noche';
}

export default function ScheduleScreen() {
  const cart = useCart();
  const designUploads = useDesignUploads();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const quote = useCartQuote();
  const studioQuery = useQuery({ queryKey: ['studio-config'], queryFn: getStudioConfig, staleTime: 60_000 });

  const minD = quote.data?.durationMinMin ?? 0;
  const maxD = quote.data?.durationMaxMin ?? 0;

  // Días con atención (horario por día de la semana; 0 = domingo) y sin bloqueo completo.
  const days = useMemo(() => {
    const cfg = studioQuery.data;
    const open = new Set((cfg?.openingHours ?? []).map((h) => h.day));
    const workingFallback = new Set(cfg?.workingDays ?? [1, 2, 3, 4, 5, 6]);
    const blocked = new Set(cfg?.blockedDates ?? []);
    const today = DateTime.now().setZone(env.studioTimeZone).startOf('day').setLocale('es');
    return Array.from({ length: DAYS_AHEAD }, (_, i) => {
      const d = today.plus({ days: i });
      const iso = d.toISODate()!;
      const weekday = d.weekday % 7;
      const works = open.size > 0 ? open.has(weekday) : workingFallback.has(weekday);
      return { iso, label: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : d.toFormat('ccc d LLL'), enabled: works && !blocked.has(iso) };
    });
  }, [studioQuery.data]);

  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [selected, setSelected] = useState<AvailabilityStart | null>(null);
  // Datos de contacto precargados de la sesión (la ruta exige sesión, así que user ya existe al montar).
  const [name, setName] = useState(() => [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim());
  const [phone, setPhone] = useState(() => user?.phone ?? '');
  const [email, setEmail] = useState(() => user?.email ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Día elegido, o el primer día con atención cuando ya se conoce el horario.
  const date = pickedDate ?? (studioQuery.data ? (days.find((d) => d.enabled)?.iso ?? days[0].iso) : null);
  const pickDate = (iso: string) => {
    setPickedDate(iso);
    setSelected(null);
  };

  const startsQuery = useQuery({
    queryKey: ['starts', date, minD, maxD],
    queryFn: () => getStartTimes(date!, minD, maxD),
    enabled: Boolean(date) && maxD > 0,
    staleTime: 0,
  });
  const starts = useMemo(() => startsQuery.data?.starts ?? [], [startsQuery.data]);
  const groups = useMemo(() => {
    const map = new Map<string, AvailabilityStart[]>();
    for (const s of starts) {
      const g = groupOf(s.start);
      map.set(g, [...(map.get(g) ?? []), s]);
    }
    return [...map.entries()];
  }, [starts]);


  const deposit = Number(studioQuery.data?.depositAmount) > 0 ? Number(studioQuery.data?.depositAmount) : 5;
  const windowMin = studioQuery.data?.paymentWindowMin ?? 15;

  const submit = async () => {
    if (!selected) return setError('Elige una hora de inicio.');
    if (!name.trim() || !phone.trim() || !email.trim()) return setError('Completa tu nombre, WhatsApp y correo.');
    setError(null);
    setSubmitting(true);
    try {
      const appt = await createCartAppointment({
        clientName: name.trim(),
        clientPhone: phone.trim(),
        clientEmail: email.trim(),
        startAt: selected.startAt,
        items: toCartPayload(cart.items),
      });
      // Fase 4.5: fotos y nota de cada servicio, a su ítem de la cita, en segundo plano (no frenan el pago)
      designUploads.start(appt.id, designTasksFor(appt, cart.items));
      cart.clear();
      void queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      router.replace({ pathname: '/(client)/payment/[id]', params: { id: appt.id } } as never);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'No se pudo crear la cita.';
      if (e instanceof ApiError && e.status === 409) {
        setSelected(null);
        void startsQuery.refetch();
        Alert.alert('Horario ocupado', msg);
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.count === 0) {
    return (
      <Screen scroll={false}>
        <View style={ui.card}>
          <Text style={ui.text}>Tu carrito está vacío.</Text>
          <Button title="Ir al catálogo" onPress={() => goToClientTab('catalog')} />
        </View>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen>
        <View style={[ui.card, { marginBottom: spacing.md }]}>
          <Text style={ui.cardTitle}>{cart.items.map((i) => i.serviceName).join(' + ')}</Text>
          {quote.data ? (
            <Text style={ui.helper}>
              {formatMoney(quote.data.priceTotal)} · Duración {formatRange(minD, maxD)}
            </Text>
          ) : (
            <ActivityIndicator color={colors.gold} />
          )}
        </View>

        <Text style={[ui.sectionTitle, { marginBottom: spacing.sm }]}>Día</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
          {days.map((d) => (
            <Chip key={d.iso} label={d.label} active={date === d.iso} disabled={!d.enabled} onPress={() => pickDate(d.iso)} />
          ))}
        </ScrollView>

        <Text style={[ui.sectionTitle, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>Hora de inicio</Text>
        {startsQuery.isLoading || quote.isLoading ? (
          <ActivityIndicator color={colors.gold} />
        ) : startsQuery.isError ? (
          <View style={ui.card}>
            <Text style={ui.error}>
              {startsQuery.error instanceof ApiError ? startsQuery.error.message : 'No se pudo cargar la disponibilidad.'}
            </Text>
            <Button title="Reintentar" variant="secondary" onPress={() => void startsQuery.refetch()} />
          </View>
        ) : startsQuery.data?.dayBlocked ? (
          <Text style={ui.helper}>{startsQuery.data.message || 'No hay atención este día.'}</Text>
        ) : starts.length === 0 ? (
          <Text style={ui.helper}>No quedan horas para esta duración este día. Prueba con otro día.</Text>
        ) : (
          <View style={{ gap: spacing.md }}>
            {groups.map(([group, list]) => (
              <View key={group} style={{ gap: 6 }}>
                <Text style={ui.helper}>{group}</Text>
                <View style={ui.chipsRow}>
                  {list.map((s) => (
                    <Chip key={s.startAt} label={s.start} active={selected?.startAt === s.startAt} onPress={() => setSelected(s)} />
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}

        {selected && (
          <View style={[ui.card, ui.cardAccent, { marginTop: spacing.lg }]}>
            <Row label="Inicio" value={selected.start} strong />
            <Row label="Salida aproximada" value={endRange(selected.startAt, minD, maxD)} />
            <Text style={ui.helper}>La hora de salida depende de cómo avance tu servicio.</Text>
          </View>
        )}

        <Text style={[ui.sectionTitle, { marginTop: spacing.xl, marginBottom: spacing.sm }]}>Tus datos</Text>
        <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
          <Input label="Nombre completo *" value={name} onChangeText={setName} />
          <Input label="WhatsApp / Teléfono *" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Input label="Correo *" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        </View>

        <View style={[ui.card, { marginBottom: spacing.xl, backgroundColor: colors.warningBg }]}>
          <Text style={ui.text}>
            Al reservar, el horario queda apartado y tendrás <Text style={ui.strong}>{windowMin} minutos</Text> para
            transferir el anticipo de <Text style={ui.strong}>{formatMoney(deposit)}</Text> y subir el comprobante.
          </Text>
        </View>
        {!!error && <Text style={[ui.error, styles.error]}>{error}</Text>}
      </Screen>

      <View style={ui.bottomBar}>
        <View style={{ flex: 1 }}>
          <Text style={ui.strong}>{selected ? `${selected.start} · ${days.find((d) => d.iso === date)?.label}` : 'Elige una hora'}</Text>
          <Text style={ui.helper}>Anticipo {formatMoney(deposit)}</Text>
        </View>
        <Button title="Reservar y pagar" onPress={submit} loading={submitting} disabled={!selected || !quote.data} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  error: { marginBottom: spacing.lg },
});

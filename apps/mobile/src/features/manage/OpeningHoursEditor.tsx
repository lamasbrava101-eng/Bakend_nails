import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { ApiError } from '@/api/client';
import { updateStudioConfig } from '@/features/booking/api';
import type { OpeningHoursRecord, StudioConfigRecord } from '@/features/booking/types';
import type { CatalogService } from '@/features/catalog/types';
import { serviceDurations } from '@/features/catalog/types';
import { Chip, ui } from '@/features/cart/ui';
import { colors, radius, spacing, typography } from '@/theme/theme';

/** Lunes primero; 0 = domingo como en la API. */
const DAYS: { day: number; label: string }[] = [
  { day: 1, label: 'Lunes' },
  { day: 2, label: 'Martes' },
  { day: 3, label: 'Miércoles' },
  { day: 4, label: 'Jueves' },
  { day: 5, label: 'Viernes' },
  { day: 6, label: 'Sábado' },
  { day: 0, label: 'Domingo' },
];
const INTERVALS = [15, 30, 60];
const PAYMENT_WINDOWS = [10, 15, 30];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

interface DayRow {
  day: number;
  enabled: boolean;
  open: string;
  close: string;
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "3 h 45", "4 h", "50 min". */
export function shortDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

/** Ejemplo en vivo con Soft Gel + Pedicure del catálogo (o valores típicos si aún no existen). */
function exampleCombo(services: CatalogService[]) {
  const find = (needle: string) => services.find((s) => s.active !== false && s.name.toLowerCase().includes(needle));
  const softGel = find('soft gel');
  const pedicure = find('pedicure');
  const a = softGel ? serviceDurations(softGel) : { min: 150, max: 180 };
  const b = pedicure ? serviceDurations(pedicure) : { min: 60, max: 70 };
  return {
    label: `${softGel?.name ?? 'Soft Gel'} + ${pedicure?.name ?? 'Pedicure'}`,
    min: a.min + b.min,
    max: a.max + b.max,
  };
}

function rowsFrom(config: StudioConfigRecord): DayRow[] {
  const hours = config.openingHours ?? [];
  return DAYS.map(({ day }) => {
    const h = hours.find((x) => x.day === day);
    return { day, enabled: Boolean(h), open: h?.open ?? '08:00', close: h?.close ?? '20:00' };
  });
}

export function OpeningHoursEditor({ config, services }: { config?: StudioConfigRecord; services: CatalogService[] }) {
  if (!config) {
    return (
      <View style={[ui.card, styles.card]}>
        <Text style={ui.cardTitle}>Horario de atención</Text>
        <Text style={ui.helper}>Cargando configuración…</Text>
      </View>
    );
  }
  // La clave reinicia el formulario cuando cambia lo guardado (por ejemplo, desde otro teléfono).
  const key = JSON.stringify([config.openingHours, config.slotIntervalMin, config.bufferMin, config.paymentWindowMin]);
  return <OpeningHoursForm key={key} config={config} services={services} />;
}

function OpeningHoursForm({ config, services }: { config: StudioConfigRecord; services: CatalogService[] }) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<DayRow[]>(() => rowsFrom(config));
  const [slotInterval, setSlotInterval] = useState(config.slotIntervalMin ?? 30);
  const [buffer, setBuffer] = useState(String(config.bufferMin ?? 15));
  const [paymentWindow, setPaymentWindow] = useState(config.paymentWindowMin ?? 15);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const bufferNum = Number(buffer);
  const bufferOk = Number.isInteger(bufferNum) && bufferNum >= 0 && bufferNum <= 120;
  const combo = exampleCombo(services);
  const b = bufferOk ? bufferNum : 0;

  const save = useMutation({
    mutationFn: (payload: Partial<StudioConfigRecord>) => updateStudioConfig(payload),
    onSuccess: async () => {
      setErr(null);
      setMsg('Horario de atención guardado.');
      await queryClient.invalidateQueries({ queryKey: ['studio-config'] });
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'No se pudo guardar el horario.');
    },
  });

  const update = (day: number, patch: Partial<DayRow>) =>
    setRows((prev) => prev.map((r) => (r.day === day ? { ...r, ...patch } : r)));

  const onSave = () => {
    setMsg(null);
    setErr(null);
    const open = rows.filter((r) => r.enabled);
    if (open.length === 0) return setErr('Activa al menos un día de atención.');
    for (const r of open) {
      const label = DAYS.find((d) => d.day === r.day)!.label;
      if (!HHMM.test(r.open) || !HHMM.test(r.close)) return setErr(`${label}: usa el formato HH:mm (por ejemplo 08:00).`);
      if (toMin(r.open) >= toMin(r.close)) return setErr(`${label}: la apertura debe ser antes del cierre.`);
    }
    if (!bufferOk) return setErr('El tiempo de limpieza debe ser de 0 a 120 minutos.');
    const openingHours: OpeningHoursRecord[] = open.map(({ day, open: o, close }) => ({ day, open: o, close }));
    save.mutate({ openingHours, slotIntervalMin: slotInterval, bufferMin: bufferNum, paymentWindowMin: paymentWindow });
  };

  return (
    <View style={[ui.card, styles.card]}>
      <Text style={ui.cardTitle}>Horario de atención</Text>
      <Text style={ui.helper}>
        Apertura y cierre de cada día. La app ofrece horas de inicio solo si el servicio completo (duración máxima) termina antes del
        cierre.
      </Text>

      <View style={{ gap: spacing.sm }}>
        {DAYS.map(({ day, label }) => {
          const r = rows.find((x) => x.day === day)!;
          return (
            <View key={day} style={[styles.dayRow, !r.enabled && { opacity: 0.6 }]}>
              <Pressable onPress={() => update(day, { enabled: !r.enabled })} style={styles.dayToggle}>
                <View style={[styles.checkbox, r.enabled && styles.checkboxOn]}>
                  {r.enabled && <GoldIcon name="check" size={14} tone="plain" color="#FFFFFF" strokeWidth={3} />}
                </View>
                <Text style={styles.dayLabel}>{label}</Text>
              </Pressable>
              {r.enabled ? (
                <View style={styles.hoursInputs}>
                  <View style={{ flex: 1 }}>
                    <Input label="Abre" value={r.open} onChangeText={(v) => update(day, { open: v })} placeholder="08:00" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input label="Cierra" value={r.close} onChangeText={(v) => update(day, { close: v })} placeholder="20:00" />
                  </View>
                </View>
              ) : (
                <Text style={[ui.helper, { flex: 1 }]}>Cerrado</Text>
              )}
            </View>
          );
        })}
      </View>

      <Text style={styles.label}>Horas de inicio cada</Text>
      <View style={ui.chipsRow}>
        {INTERVALS.map((n) => (
          <Chip key={n} label={`${n} min`} active={slotInterval === n} onPress={() => setSlotInterval(n)} />
        ))}
      </View>

      <Input
        label="Minutos de limpieza entre clientas"
        value={buffer}
        onChangeText={setBuffer}
        keyboardType="number-pad"
        error={bufferOk ? undefined : 'De 0 a 120 minutos'}
      />

      <Text style={styles.label}>Plazo para pagar el anticipo</Text>
      <View style={ui.chipsRow}>
        {PAYMENT_WINDOWS.map((n) => (
          <Chip key={n} label={`${n} min`} active={paymentWindow === n} onPress={() => setPaymentWindow(n)} />
        ))}
      </View>

      <View style={styles.example}>
        <Text style={ui.strong}>Ejemplo</Text>
        <Text style={ui.text}>
          {combo.label} ocupa{' '}
          <Text style={ui.strong}>
            {combo.min === combo.max ? shortDuration(combo.max + b) : `${shortDuration(combo.min + b)} – ${shortDuration(combo.max + b)}`}
          </Text>
          {b > 0 ? ` (servicio ${shortDuration(combo.min)} – ${shortDuration(combo.max)} + ${b} min de limpieza)` : ''}.
        </Text>
        <Text style={ui.helper}>
          La agenda reserva {shortDuration(combo.max + b)}. Al final del día la limpieza no cuenta: basta con que el servicio termine antes
          del cierre. La clienta tendrá {paymentWindow} minutos para subir el comprobante.
        </Text>
      </View>

      {!!err && <Text style={ui.error}>{err}</Text>}
      {!!msg && <Text style={styles.success}>{msg}</Text>}
      <Button title={save.isPending ? 'Guardando...' : 'Guardar horario de atención'} onPress={onSave} loading={save.isPending} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.lg, gap: spacing.md },
  label: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  // Con la letra grande del sistema, las horas bajan debajo del día en vez de cortar «Miércoles»
  dayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderGoldSoft,
  },
  dayToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 118, minHeight: 44 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.pearl,
  },
  checkboxOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  dayLabel: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, lineHeight: typography.lineHeight.sm, color: colors.cacao },
  hoursInputs: { flexGrow: 1, flexBasis: 160, minWidth: 160, flexDirection: 'row', gap: spacing.sm },
  example: {
    backgroundColor: colors.cream,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.gold,
    padding: spacing.md,
    gap: 4,
  },
  success: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: '#1F6B3A' },
});

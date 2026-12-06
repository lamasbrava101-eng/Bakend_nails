import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Input } from '@/components/ui/Input';
import { colors, typography } from '@/theme/theme';
import { shortDuration } from './OpeningHoursEditor';

/** Valor que se entrega si los minutos pasan de 59: no es un número, así la validación de siempre lo rechaza. */
const INVALID = 'invalid';

function split(totalText: string): { h: string; m: string } {
  const n = Number(totalText);
  if (!totalText || !Number.isInteger(n) || n < 0) return { h: '', m: '' };
  return { h: String(Math.floor(n / 60)), m: String(n % 60) };
}

/** Total en minutos como texto: '' si ambas casillas están vacías; INVALID si los minutos no van de 0 a 59. */
function combine(h: string, m: string): string {
  if (!h.trim() && !m.trim()) return '';
  const hours = h.trim() ? Number(h) : 0;
  const mins = m.trim() ? Number(m) : 0;
  if (!Number.isInteger(hours) || hours < 0 || !Number.isInteger(mins) || mins < 0 || mins > 59) return INVALID;
  return String(hours * 60 + mins);
}

const digits = (t: string) => t.replace(/[^0-9]/g, '');

/**
 * Duración en dos casillas, "Horas" y "Minutos" (0–59), con el total en vivo: "= 3 h 30 (210 min)".
 * Recibe y entrega el total en minutos como texto (lo que valida el formulario y envía a la API).
 * Si el formulario cambia el valor desde afuera (por ejemplo, al limpiarlo), las casillas se actualizan.
 */
export function DurationInput({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (totalMinutes: string) => void;
  error?: string;
}) {
  const [parts, setParts] = useState(() => split(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    // Cambio externo (reset del formulario o servicio recargado): repartir de nuevo en horas y minutos
    setLastValue(value);
    setParts(split(value));
  }

  const update = (next: { h: string; m: string }) => {
    setParts(next);
    const total = combine(next.h, next.m);
    setLastValue(total);
    onChange(total);
  };

  const total = combine(parts.h, parts.m);
  const minutesOutOfRange = total === INVALID;
  const n = Number(total);

  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Input label="Horas" value={parts.h} onChangeText={(t) => update({ ...parts, h: digits(t) })} keyboardType="number-pad" maxLength={2} placeholder="0" />
        </View>
        <View style={{ flex: 1 }}>
          <Input label="Minutos" value={parts.m} onChangeText={(t) => update({ ...parts, m: digits(t) })} keyboardType="number-pad" maxLength={2} placeholder="0" />
        </View>
      </View>
      {minutesOutOfRange ? (
        <Text style={styles.error}>Los minutos van de 0 a 59.</Text>
      ) : total && n > 0 ? (
        <Text style={styles.total}>
          = {shortDuration(n)} ({n} min)
        </Text>
      ) : null}
      {!!error && !minutesOutOfRange && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  row: { flexDirection: 'row', gap: 8 },
  total: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.gold },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark },
});

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ApiError } from '@/api/client';
import { getAllEffects, getAllLengths, updateEffect, updateLength } from '@/features/catalog/api';
import type { CatalogEffect, NailLength } from '@/features/catalog/types';
import { formatDuration, formatMoney } from '@/lib/format';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

function parseNumber(v: string): number {
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

/* ───────────── Efectos / adicionales ───────────── */

function EffectRow({ effect, onSaved }: { effect: CatalogEffect; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(effect.name);
  const [price, setPrice] = useState(String(effect.price));
  const [duration, setDuration] = useState(String(effect.durationMin));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setName(effect.name);
      setPrice(String(effect.price));
      setDuration(String(effect.durationMin));
      setErr(null);
    }
  }, [effect, editing]);

  const mutation = useMutation({
    mutationFn: (patch: Parameters<typeof updateEffect>[1]) => updateEffect(effect.id, patch),
    onSuccess: async () => {
      setErr(null);
      setEditing(false);
      await onSaved();
    },
    onError: (e) => setErr(errorMessage(e, 'No se pudo actualizar el efecto.')),
  });

  const onSave = () => {
    const p = parseNumber(price);
    const d = parseNumber(duration);
    if (!name.trim()) return setErr('Ingresa el nombre.');
    if (!Number.isFinite(p) || p < 0) return setErr('Ingresa un precio válido.');
    if (!Number.isInteger(d) || d < 0) return setErr('Ingresa los minutos como número entero.');
    mutation.mutate({ name: name.trim(), price: p, durationMin: d });
  };

  return (
    <View style={[styles.item, !effect.active && styles.itemInactive]}>
      <Text style={styles.itemName}>{effect.name}</Text>
      <Text style={styles.itemMeta}>
        +{formatMoney(effect.price)} · +{formatDuration(effect.durationMin)}
        {effect.type === 'REMOVAL' ? ' · Retiro' : ''}
        {effect.active ? '' : ' · Inactivo (no se muestra a las clientas)'}
      </Text>

      {editing ? (
        <View style={styles.form}>
          <Input label="Nombre" value={name} onChangeText={setName} />
          <Input label="Precio extra ($)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          <Input label="Tiempo adicional (minutos)" value={duration} onChangeText={setDuration} keyboardType="number-pad" />
          {!!err && <Text style={styles.error}>{err}</Text>}
          <View style={styles.row}>
            <Button title="Cancelar" variant="ghost" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            <Button title="Guardar" onPress={onSave} loading={mutation.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      ) : (
        <>
          {!!err && <Text style={styles.error}>{err}</Text>}
          <View style={styles.row}>
            <Button title="Editar" variant="secondary" onPress={() => setEditing(true)} style={{ flex: 1 }} />
            <Button
              title={effect.active ? 'Desactivar' : 'Activar'}
              variant={effect.active ? 'ghost' : 'primary'}
              onPress={() => mutation.mutate({ active: !effect.active })}
              loading={mutation.isPending}
              style={{ flex: 1 }}
            />
          </View>
        </>
      )}
    </View>
  );
}

/* ───────────── Largos ───────────── */

function LengthRow({ length, onSaved }: { length: NailLength; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(length.label);
  const [priceMod, setPriceMod] = useState(String(length.priceModifier));
  const [durationMod, setDurationMod] = useState(String(length.durationModifier));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setLabel(length.label);
      setPriceMod(String(length.priceModifier));
      setDurationMod(String(length.durationModifier));
      setErr(null);
    }
  }, [length, editing]);

  const mutation = useMutation({
    mutationFn: (patch: Parameters<typeof updateLength>[1]) => updateLength(length.id, patch),
    onSuccess: async () => {
      setErr(null);
      setEditing(false);
      await onSaved();
    },
    onError: (e) => setErr(errorMessage(e, 'No se pudo actualizar el largo.')),
  });

  const onSave = () => {
    const p = parseNumber(priceMod);
    const d = parseNumber(durationMod);
    if (!label.trim()) return setErr('Ingresa el nombre del largo.');
    if (!Number.isFinite(p)) return setErr('Ingresa un precio válido (puede ser 0).');
    if (!Number.isInteger(d)) return setErr('Ingresa los minutos como número entero (puede ser 0).');
    mutation.mutate({ label: label.trim(), priceModifier: p, durationModifier: d });
  };

  return (
    <View style={[styles.item, !length.active && styles.itemInactive]}>
      <Text style={styles.itemName}>{length.label} ({length.code})</Text>
      <Text style={styles.itemMeta}>
        {length.priceModifier >= 0 ? '+' : '-'}{formatMoney(Math.abs(length.priceModifier))} ·{' '}
        {length.durationModifier >= 0 ? '+' : '-'}{formatDuration(Math.abs(length.durationModifier))}
        {length.active ? '' : ' · Inactivo (no se muestra a las clientas)'}
      </Text>

      {editing ? (
        <View style={styles.form}>
          <Input label="Nombre visible" value={label} onChangeText={setLabel} />
          <Input label="Precio extra sobre el servicio ($)" value={priceMod} onChangeText={setPriceMod} keyboardType="numbers-and-punctuation" />
          <Input label="Tiempo extra (minutos)" value={durationMod} onChangeText={setDurationMod} keyboardType="numbers-and-punctuation" />
          {!!err && <Text style={styles.error}>{err}</Text>}
          <View style={styles.row}>
            <Button title="Cancelar" variant="ghost" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            <Button title="Guardar" onPress={onSave} loading={mutation.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      ) : (
        <>
          {!!err && <Text style={styles.error}>{err}</Text>}
          <View style={styles.row}>
            <Button title="Editar" variant="secondary" onPress={() => setEditing(true)} style={{ flex: 1 }} />
            <Button
              title={length.active ? 'Desactivar' : 'Activar'}
              variant={length.active ? 'ghost' : 'primary'}
              onPress={() => mutation.mutate({ active: !length.active })}
              loading={mutation.isPending}
              style={{ flex: 1 }}
            />
          </View>
        </>
      )}
    </View>
  );
}

/* ───────────── Contenedor ───────────── */

export function CatalogExtrasEditor() {
  const queryClient = useQueryClient();

  const effectsQuery = useQuery({ queryKey: ['catalog', 'effects', 'manage'], queryFn: () => getAllEffects() });
  const lengthsQuery = useQuery({ queryKey: ['catalog', 'lengths', 'manage'], queryFn: () => getAllLengths() });

  // Refresca también las listas que ven las clientas y la agenda
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
  };

  const effects = effectsQuery.data ?? [];
  const lengths = [...(lengthsQuery.data ?? [])].sort((a, b) => 'SMLXL'.indexOf(a.code) - 'SMLXL'.indexOf(b.code));

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Efectos y adicionales existentes</Text>
        <Text style={styles.helper}>Edita precio y tiempo, o desactiva los que ya no ofreces (no se borran de citas anteriores).</Text>
        {effectsQuery.isLoading ? (
          <Text style={styles.helper}>Cargando…</Text>
        ) : effectsQuery.isError ? (
          <Button title="Reintentar" variant="secondary" onPress={() => void effectsQuery.refetch()} />
        ) : effects.length === 0 ? (
          <Text style={styles.helper}>No hay efectos registrados.</Text>
        ) : (
          <View style={{ gap: spacing.md }}>
            {effects.map((e) => (
              <EffectRow key={e.id} effect={e} onSaved={invalidate} />
            ))}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Largos de uña</Text>
        <Text style={styles.helper}>Precio y tiempo que se suman al servicio según el largo elegido por la clienta.</Text>
        {lengthsQuery.isLoading ? (
          <Text style={styles.helper}>Cargando…</Text>
        ) : lengthsQuery.isError ? (
          <Button title="Reintentar" variant="secondary" onPress={() => void lengthsQuery.refetch()} />
        ) : lengths.length === 0 ? (
          <Text style={styles.helper}>No hay largos registrados.</Text>
        ) : (
          <View style={{ gap: spacing.md }}>
            {lengths.map((l) => (
              <LengthRow key={l.id} length={l} onSaved={invalidate} />
            ))}
          </View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.md,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.lg,
    color: colors.cacao,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
    lineHeight: 18,
  },
  item: {
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.cream,
  },
  itemInactive: {
    opacity: 0.65,
  },
  itemName: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  itemMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.text,
  },
  form: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  error: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.dangerDark,
  },
});

import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ApiError } from '@/api/client';
import { env } from '@/config/env';
import { getServices, quoteCart } from '@/features/catalog/api';
import { colors, radius, spacing, typography } from '@/theme/theme';
import {
  EXPENSE_CATEGORIES,
  createFinanceEntry,
  deleteFinanceEntry,
  updateFinanceEntry,
  type ExpenseCategory,
  type FinanceEntry,
  type FinanceKind,
} from './api';

function isRealDate(s: string): boolean {
  return DateTime.fromISO(s, { zone: 'utc' }).isValid && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

const schema = z
  .object({
    kind: z.enum(['WALK_IN', 'EXPENSE']),
    amount: z
      .string()
      .trim()
      .regex(/^\d+([.,]\d{1,2})?$/, 'Escribe un monto válido, por ejemplo 15 o 15.50')
      .refine((v) => Number(v.replace(',', '.')) > 0, 'El monto debe ser mayor que 0'),
    date: z.string().trim().refine(isRealDate, 'Usa el formato AAAA-MM-DD, por ejemplo 2026-12-07'),
    category: z.enum(['PURCHASE', 'INVESTMENT', 'FIXED', 'OTHER']).optional(),
    clientName: z.string().trim().max(120, 'Máximo 120 caracteres'),
    serviceId: z.string().optional(),
    itemName: z.string().trim().max(120, 'Máximo 120 caracteres'),
    quantity: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 100000), 'Escribe un número entero, por ejemplo 3'),
    storeName: z.string().trim().max(120, 'Máximo 120 caracteres'),
    note: z.string().trim().max(300, 'Máximo 300 caracteres'),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'EXPENSE' && !v.category) {
      ctx.addIssue({ code: 'custom', path: ['category'], message: 'Elige una categoría' });
    }
    if (v.kind === 'EXPENSE' && !v.itemName.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemName'],
        message: v.category === 'INVESTMENT' ? 'Escribe en qué invertiste' : 'Escribe qué compraste',
      });
    }
  });

type FormValues = z.infer<typeof schema>;

type Props = {
  visible: boolean;
  kind: FinanceKind;
  /** Registro a editar; sin él, se crea uno nuevo. */
  entry?: FinanceEntry | null;
  onClose: () => void;
};

const todayIso = () => DateTime.now().setZone(env.studioTimeZone).toISODate()!;

function defaults(kind: FinanceKind, entry?: FinanceEntry | null): FormValues {
  return {
    kind,
    amount: entry ? entry.amount.toFixed(2) : '',
    date: entry?.date ?? todayIso(),
    category: entry?.category ?? undefined,
    clientName: entry?.clientName ?? '',
    serviceId: entry?.serviceId ?? undefined,
    itemName: entry?.itemName ?? '',
    quantity: entry?.quantity != null ? String(entry.quantity) : '',
    storeName: entry?.storeName ?? '',
    note: entry?.note ?? '',
  };
}

/**
 * Ventana para crear o editar una clienta sin cita o un egreso.
 * La pantalla la monta con una key por apertura: así el formulario empieza limpio sin efectos.
 */
export function FinanceEntryModal({ visible, kind, entry, onClose }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const isWalkIn = kind === 'WALK_IN';
  const editing = !!entry;

  const { control, handleSubmit, setValue, getValues, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults(kind, entry),
  });

  const servicesQuery = useQuery({
    queryKey: ['catalog', 'services'],
    queryFn: () => getServices(),
    enabled: visible && isWalkIn,
    staleTime: 5 * 60_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['finance'] });

  const saveMutation = useMutation({
    mutationFn: async (v: FormValues) => {
      const amount = Number(v.amount.replace(',', '.'));
      const note = v.note.trim();
      if (editing && entry) {
        return updateFinanceEntry(
          entry.id,
          isWalkIn
            ? { amount, date: v.date, clientName: v.clientName.trim() || null, serviceId: v.serviceId ?? null, note: note || null }
            : {
                amount,
                date: v.date,
                category: v.category as ExpenseCategory,
                itemName: v.itemName.trim(),
                quantity: v.quantity ? Number(v.quantity) : null,
                storeName: v.storeName.trim() || null,
                note: note || null,
              },
        );
      }
      return createFinanceEntry(
        isWalkIn
          ? {
              kind: 'WALK_IN',
              amount,
              date: v.date,
              ...(v.clientName.trim() ? { clientName: v.clientName.trim() } : {}),
              ...(v.serviceId ? { serviceId: v.serviceId } : {}),
              ...(note ? { note } : {}),
            }
          : {
              kind: 'EXPENSE',
              amount,
              date: v.date,
              category: v.category as ExpenseCategory,
              itemName: v.itemName.trim(),
              ...(v.quantity ? { quantity: Number(v.quantity) } : {}),
              ...(v.storeName.trim() ? { storeName: v.storeName.trim() } : {}),
              ...(note ? { note } : {}),
            },
      );
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setServerError(e instanceof ApiError ? e.message : 'No se pudo guardar. Inténtalo de nuevo.'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteFinanceEntry(entry!.id),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setServerError(e instanceof ApiError ? e.message : 'No se pudo borrar. Inténtalo de nuevo.'),
  });

  const confirmDelete = () => {
    Alert.alert(isWalkIn ? 'Borrar clienta sin cita' : 'Borrar egreso', '¿Seguro? Dejará de sumar en Finanzas.', [
      { text: 'Volver', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: () => deleteMutation.mutate() },
    ]);
  };

  /** Al elegir un servicio, el precio se llena con la cotización (se puede cambiar después). */
  const pickService = async (serviceId: string, basePrice: number) => {
    const same = getValues('serviceId') === serviceId;
    setValue('serviceId', same ? undefined : serviceId, { shouldDirty: true });
    if (same) return;
    setQuoting(true);
    try {
      const q = await quoteCart([{ serviceId, effectIds: [], includeRemoval: false }]);
      setValue('amount', (q.items[0]?.price ?? q.priceTotal).toFixed(2), { shouldValidate: true });
    } catch {
      setValue('amount', basePrice.toFixed(2), { shouldValidate: true });
    } finally {
      setQuoting(false);
    }
  };

  const busy = saveMutation.isPending || deleteMutation.isPending;
  const selectedService = useWatch({ control, name: 'serviceId' });
  const selectedCategory = useWatch({ control, name: 'category' });
  const title = isWalkIn ? (editing ? 'Clienta sin cita' : 'Nueva clienta sin cita') : editing ? 'Egreso' : 'Nuevo egreso';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => {
      if (!busy) onClose();
    }}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card}>
          <ScrollView contentContainerStyle={{ gap: spacing.md }} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>{title}</Text>
            {isWalkIn && (
              <Text style={styles.helper}>Suma a tus ingresos. No crea una cita ni ocupa un turno de la agenda.</Text>
            )}

            {isWalkIn ? (
              <>
                <Controller
                  control={control}
                  name="clientName"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label="Nombre de la clienta (opcional)"
                      value={value}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      error={formState.errors.clientName?.message}
                    />
                  )}
                />
                <Text style={styles.label}>Servicio</Text>
                {servicesQuery.isLoading ? (
                  <Text style={styles.helper}>Cargando servicios…</Text>
                ) : (
                  <View style={styles.chips}>
                    {(servicesQuery.data ?? []).map((s) => {
                      const active = selectedService === s.id;
                      return (
                        <Pressable
                          key={s.id}
                          onPress={() => void pickService(s.id, s.basePrice)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>{s.name}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                {editing && entry?.serviceName && !selectedService && (
                  <Text style={styles.helper}>Servicio guardado: {entry.serviceName}</Text>
                )}
              </>
            ) : (
              <>
                <Text style={styles.label}>Categoría</Text>
                <View style={{ gap: spacing.sm }}>
                  {EXPENSE_CATEGORIES.map((c) => {
                    const active = selectedCategory === c.key;
                    return (
                      <Pressable
                        key={c.key}
                        onPress={() => setValue('category', c.key, { shouldValidate: true, shouldDirty: true })}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        style={[styles.category, active && styles.categoryActive]}
                      >
                        <Text style={[styles.categoryTitle, active && styles.chipTextActive]}>{c.label}</Text>
                        <Text style={[styles.categoryHint, active && styles.chipTextActive]}>{c.hint}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {!!formState.errors.category && <Text style={styles.error}>{formState.errors.category.message}</Text>}
                <Controller
                  control={control}
                  name="itemName"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={selectedCategory === 'INVESTMENT' ? '¿En qué invertiste? *' : '¿Qué compraste? *'}
                      placeholder={selectedCategory === 'INVESTMENT' ? 'Ej. Lámpara UV' : 'Ej. Esmalte semipermanente rosa'}
                      maxLength={120}
                      value={value}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      error={formState.errors.itemName?.message}
                    />
                  )}
                />
                <Text style={styles.helper}>Ejemplos: «Esmalte semipermanente rosa», «Lámpara UV», «Arriendo de diciembre».</Text>
                <View style={styles.actions}>
                  <View style={{ flex: 1 }}>
                    <Controller
                      control={control}
                      name="quantity"
                      render={({ field: { onChange, onBlur, value } }) => (
                        <Input
                          label="Cantidad (opcional)"
                          keyboardType="number-pad"
                          placeholder="Ej. 3"
                          value={value}
                          onBlur={onBlur}
                          onChangeText={onChange}
                          error={formState.errors.quantity?.message}
                        />
                      )}
                    />
                  </View>
                  <View style={{ flex: 2 }}>
                    <Controller
                      control={control}
                      name="storeName"
                      render={({ field: { onChange, onBlur, value } }) => (
                        <Input
                          label="Dónde lo compraste (opcional)"
                          maxLength={120}
                          value={value}
                          onBlur={onBlur}
                          onChangeText={onChange}
                          error={formState.errors.storeName?.message}
                        />
                      )}
                    />
                  </View>
                </View>
              </>
            )}

            <Controller
              control={control}
              name="amount"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={isWalkIn ? (quoting ? 'Precio (cotizando…)' : 'Precio cobrado ($)') : 'Monto ($)'}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.amount?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="date"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Fecha (AAAA-MM-DD)"
                  autoCapitalize="none"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.date?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="note"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Nota (opcional)"
                  multiline
                  maxLength={300}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.note?.message}
                />
              )}
            />

            {!!serverError && <Text style={styles.error}>{serverError}</Text>}

            <View style={styles.actions}>
              <Button title="Cancelar" variant="ghost" onPress={onClose} disabled={busy} style={{ flex: 1 }} />
              <Button
                title={saveMutation.isPending ? 'Guardando…' : 'Guardar'}
                onPress={handleSubmit((v) => saveMutation.mutate(v))}
                loading={saveMutation.isPending}
                disabled={busy || quoting}
                style={{ flex: 1 }}
              />
            </View>
            {editing && <Button title="Borrar" variant="danger" onPress={confirmDelete} loading={deleteMutation.isPending} disabled={busy} />}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  card: {
    maxHeight: '90%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao },
  label: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.cacao },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: typography.lineHeight.sm },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.pearl,
  },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipText: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.cacao },
  chipTextActive: { color: '#FFFFFF' },
  category: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.pearl,
    gap: 2,
  },
  categoryActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  categoryTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  categoryHint: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});

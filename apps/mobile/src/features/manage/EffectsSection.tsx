import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { createEffect } from '@/features/catalog/api';
import type { EffectType } from '@/features/catalog/types';
import { EffectsListEditor } from '@/features/catalog/CatalogExtrasEditor';
import { ApiError } from '@/api/client';
import { Feedback, SelectChips, manageStyles as styles, parseNumber } from './shared';

const EFFECT_TYPES: { value: EffectType; label: string }[] = [
  { value: 'EFFECT', label: 'Efecto / adicional' },
  { value: 'REMOVAL', label: 'Retiro' },
];

const effectSchema = z.object({
  name: z.string().min(1, 'Ingresa el nombre'),
  type: z.enum(['EFFECT', 'REMOVAL']),
  price: z.string().min(1, 'Ingresa el precio extra').refine((v) => parseNumber(v) >= 0, 'Precio inválido'),
});
type EffectForm = z.infer<typeof effectSchema>;

/** Gestión → Efectos y adicionales: crear uno nuevo y editar o desactivar los existentes. */
export function EffectsSection() {
  const queryClient = useQueryClient();
  const [effectMsg, setEffectMsg] = useState<string | null>(null);
  const [effectErr, setEffectErr] = useState<string | null>(null);

  const effectForm = useForm<EffectForm>({
    resolver: zodResolver(effectSchema),
    defaultValues: { name: '', type: 'EFFECT', price: '' },
  });

  const createEffectMutation = useMutation({
    mutationFn: createEffect,
    onSuccess: async () => {
      setEffectErr(null);
      setEffectMsg('Efecto/adicional creado correctamente.');
      effectForm.reset({ name: '', type: effectForm.getValues('type'), price: '' });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
    onError: (e) => {
      setEffectMsg(null);
      setEffectErr(e instanceof ApiError ? e.message : 'No se pudo crear el efecto/adicional.');
    },
  });

  const onCreateEffect = (values: EffectForm) => {
    setEffectMsg(null);
    setEffectErr(null);
    createEffectMutation.mutate({
      name: values.name.trim(),
      type: values.type,
      price: parseNumber(values.price),
      durationMin: 0, // efectos y adicionales solo cambian el precio; no alargan la cita
      active: true,
    });
  };

  const errors = effectForm.formState.errors;

  return (
    <>
      <EffectsListEditor />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Agregar efecto / adicional</Text>
        <View style={styles.form}>
          <Controller
            control={effectForm.control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Nombre *" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.name?.message} />
            )}
          />
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Tipo *</Text>
            <Controller
              control={effectForm.control}
              name="type"
              render={({ field: { value, onChange } }) => (
                <SelectChips<EffectType>
                  value={value}
                  options={EFFECT_TYPES.map((t) => t.value)}
                  onChange={onChange}
                  getLabel={(v) => EFFECT_TYPES.find((t) => t.value === v)?.label ?? v}
                />
              )}
            />
          </View>
          <Controller
            control={effectForm.control}
            name="price"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio extra ($) *" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.price?.message} />
            )}
          />
          <Text style={styles.helperText}>Los efectos y adicionales solo suman al precio; la duración la define cada servicio.</Text>
          <Feedback error={effectErr} success={effectMsg} />
          <Button
            title={createEffectMutation.isPending ? 'Guardando...' : 'Crear efecto/adicional'}
            onPress={effectForm.handleSubmit(onCreateEffect)}
            loading={createEffectMutation.isPending}
          />
        </View>
      </View>
    </>
  );
}

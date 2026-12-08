/**
 * Piezas compartidas por las pantallas de Gestión (antes todo vivía en manage-catalog.tsx).
 * Se movieron tal cual: mismas validaciones, mismos textos y mismo comportamiento.
 */
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getStudioConfig, updateStudioConfig } from '@/features/booking/api';
import type { StudioConfigRecord } from '@/features/booking/types';
import { ApiError } from '@/api/client';
import { colors, radius, spacing, typography, cardStyle } from '@/theme/theme';

export function parseNumber(v: string): number {
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

export const isPositiveInt = (v: string) => Number.isInteger(parseNumber(v)) && parseNumber(v) > 0;

/** Duración mínima y máxima de un servicio: enteros > 0 y mínimo ≤ máximo. Devuelve el error o null. */
export function durationRangeError(minText: string, maxText: string): string | null {
  if (!isPositiveInt(minText) || !isPositiveInt(maxText)) return 'Las duraciones deben ser mayores que 0 (revisa horas y minutos).';
  if (parseNumber(minText) > parseNumber(maxText)) return 'La duración mínima no puede ser mayor que la máxima.';
  return null;
}

/** Menos que esto es casi seguro un error de tipeo (por ejemplo "3" pensando en horas): se pide confirmar. */
const SHORT_DURATION_MIN = 15;

/**
 * Si alguna duración es menor de 15 min, pregunta "¿Seguro? Son solo X minutos" antes de guardar.
 * Sin duraciones cortas, guarda de inmediato.
 */
export function confirmShortDurations(minutes: number[], save: () => void) {
  const shortest = Math.min(...minutes);
  if (shortest >= SHORT_DURATION_MIN) return save();
  Alert.alert(
    '¿Seguro?',
    `Son solo ${shortest} ${shortest === 1 ? 'minuto' : 'minutos'}. Revisa las horas y los minutos del servicio.`,
    [
      { text: 'Corregir', style: 'cancel' },
      { text: 'Sí, guardar', onPress: save },
    ],
  );
}

export async function pickImageDataUrl(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Permiso requerido', 'Necesitamos acceso a tus imágenes para seleccionar la foto de referencia.');
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 0.7,
    base64: true,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  if (asset.base64) {
    const mime = asset.mimeType || 'image/jpeg';
    return `data:${mime};base64,${asset.base64}`;
  }
  return asset.uri ?? null;
}

export function newLocalId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function SelectChips<T extends string>({
  value,
  options,
  onChange,
  getLabel,
}: {
  value: T;
  options: T[];
  onChange: (v: T) => void;
  getLabel: (v: T) => string;
}) {
  return (
    <View style={manageStyles.chipsRow}>
      {options.map((opt) => {
        const active = opt === value;
        return (
          <Pressable key={opt} onPress={() => onChange(opt)} style={[manageStyles.chip, active ? manageStyles.chipActive : manageStyles.chipInactive]}>
            <Text style={[manageStyles.chipText, active ? manageStyles.chipTextActive : manageStyles.chipTextInactive]}>{getLabel(opt)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Mensaje de éxito o error bajo un formulario. */
export function Feedback({ error, success }: { error?: string | null; success?: string | null }) {
  return (
    <>
      {!!error && <Text style={manageStyles.error}>{error}</Text>}
      {!!success && <Text style={manageStyles.success}>{success}</Text>}
    </>
  );
}

export function useStudioConfigQuery() {
  return useQuery({ queryKey: ['studio-config'], queryFn: getStudioConfig });
}

/**
 * Guardado PARCIAL de la configuración: cada pantalla envía solo lo suyo y la API (PUT /studio-config)
 * conserva el resto. Devuelve el estado de los mensajes para mostrarlos con <Feedback />.
 */
export function useSaveConfig(successMessage: string, fallbackError = 'No se pudo guardar la configuración.') {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (payload: Partial<StudioConfigRecord>) => updateStudioConfig(payload),
    onSuccess: async () => {
      setErr(null);
      setMsg(successMessage);
      await queryClient.invalidateQueries({ queryKey: ['studio-config'] });
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : fallbackError);
    },
  });
  const save = (payload: Partial<StudioConfigRecord> | null) => {
    setMsg(null);
    if (!payload) return;
    setErr(null);
    mutation.mutate(payload);
  };
  /** Para errores de validación propios de la pantalla. */
  const fail = (message: string) => {
    setMsg(null);
    setErr(message);
  };
  return { save, fail, msg, err, saving: mutation.isPending };
}

/**
 * Espera la configuración y monta el formulario con ella. El formulario toma sus valores iniciales
 * al montarse (useState), sin efectos que copien datos al estado.
 */
export function WithStudioConfig({ children }: { children: (cfg: StudioConfigRecord) => React.ReactNode }) {
  const query = useStudioConfigQuery();
  if (query.isLoading) return <Text style={manageStyles.helperText}>Cargando configuración…</Text>;
  if (query.isError || !query.data) {
    return (
      <View style={manageStyles.card}>
        <Text style={manageStyles.cardTitle}>No se pudo cargar la configuración</Text>
        <Text style={manageStyles.helperText}>
          {query.error instanceof ApiError ? query.error.message : 'Revisa tu conexión e inténtalo de nuevo.'}
        </Text>
        <Pressable onPress={() => void query.refetch()} accessibilityRole="button">
          <Text style={[manageStyles.label, { color: colors.gold }]}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }
  return <>{children(query.data)}</>;
}

export const manageStyles = StyleSheet.create({
  helperText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: typography.lineHeight.sm,
  },
  card: {
    ...cardStyle,
    gap: spacing.sm,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao, textAlign: 'center', lineHeight: typography.lineHeight.md,
  },
  form: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  label: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipInactive: { backgroundColor: colors.nude, borderColor: colors.borderGold },
  chipText: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.xs },
  chipTextActive: { color: '#FFFFFF' },
  chipTextInactive: { color: colors.cacao },
  error: { color: colors.dangerDark, fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm },
  success: { color: colors.success, fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm },
  accountEditor: {
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  accountHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  accountEditorTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  smallBtn: { minHeight: 36, paddingVertical: 6, paddingHorizontal: 10 },
  previewImage: {
    width: '100%',
    height: 160,
    borderRadius: radius.md,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  rowBtns: { flexDirection: 'row', gap: spacing.sm },
  existingItem: {
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.nude,
    gap: spacing.sm,
  },
  existingTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  existingThumb: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    backgroundColor: colors.pearl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  existingThumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  thumbPlaceholderText: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xxs, lineHeight: typography.lineHeight.xxs, color: colors.textMuted, textAlign: 'center' },
  existingName: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  existingMeta: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.gold },
  existingMetaSmall: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
  privateLocationBox: {
    marginTop: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
    gap: spacing.sm,
  },
  privateLocationTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  blockedDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
  },
  blockedDateText: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.cacao },
  slotToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
  },
  slotToggleTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  slotToggleMeta: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted, lineHeight: typography.lineHeight.xs },
  slotToggleBtn: { minHeight: 36, paddingVertical: 6, paddingHorizontal: 10 },
});

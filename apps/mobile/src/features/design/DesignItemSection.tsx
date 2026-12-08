import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import { ApiError } from '@/api/client';
import type { AppointmentItemRecord, AppointmentRecord } from '@/features/booking/types';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { deleteDesignPhoto, saveDesignNote, uploadDesignPhoto } from './api';
import { DesignPhotoStrip } from './DesignPhotoStrip';
import { DESIGN_NOTE_MAX, MAX_DESIGN_PHOTOS, pickDesignPhotos } from './photos';
import {
  DESIGN_FIELD_LABEL,
  DESIGN_FIELD_PLACEHOLDER,
  DesignPreferenceChips,
  DesignPreferenceTag,
  type DesignPreference,
} from './preference';

/** La clienta puede cambiar sus diseños mientras la cita esté activa y no haya empezado (misma regla que la API). */
export function canEditDesign(appt: AppointmentRecord): boolean {
  if (appt.status !== 'PENDING_PAYMENT' && appt.status !== 'CONFIRMED') return false;
  return new Date(appt.startAt).getTime() > Date.now();
}

/** Total de fotos del diseño en la cita (para el ícono de cámara de la agenda). */
export function designPhotoCount(appt: AppointmentRecord): number {
  return (appt.items ?? []).reduce((n, i) => n + (i.designPhotos?.length ?? 0), 0);
}

/** Solo lectura (manicurista, historial): miniaturas con visor, "Igual a la foto" / "Con cambios" y la nota. */
export function DesignReadOnly({ item, size = 64 }: { item: AppointmentItemRecord; size?: number }) {
  const photos = item.designPhotos ?? [];
  if (photos.length === 0 && !item.designNote && !item.designPreference) return null;
  return (
    <View style={styles.readOnly}>
      {photos.length > 0 && (
        <DesignPhotoStrip photos={photos.map((p) => ({ key: p.id, uri: p.url }))} size={size} title={item.serviceName} />
      )}
      <DesignPreferenceTag value={item.designPreference} />
      {!!item.designNote && (
        <IconLabel icon="note" size={16} style={styles.noteRow2} textStyle={styles.note}>
          {item.designNote}
        </IconLabel>
      )}
    </View>
  );
}

/**
 * Mis citas → detalle: por servicio, ver, agregar o quitar fotos y cambiar la opción y la nota hasta antes de la cita.
 * Cada cambio va directo a la API y `onUpdated` recibe la cita actualizada.
 */
export function DesignItemEditor({
  appt,
  item,
  onUpdated,
}: {
  appt: AppointmentRecord;
  item: AppointmentItemRecord;
  onUpdated: (appt: AppointmentRecord) => void;
}) {
  const itemId = item.id as string;
  const photos = item.designPhotos ?? [];
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState(item.designNote ?? '');
  const [savingNote, setSavingNote] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [preference, setPreference] = useState<DesignPreference | null>(item.designPreference ?? null);
  const noteChanged = note.trim() !== (item.designNote ?? '') || preference !== (item.designPreference ?? null);

  const fail = (e: unknown, fallback: string) => setError(e instanceof ApiError ? e.message : fallback);

  const add = async (source: 'library' | 'camera') => {
    setError(null);
    setAdding(true);
    try {
      const uris = await pickDesignPhotos(source, MAX_DESIGN_PHOTOS - photos.length);
      for (const uri of uris) onUpdated(await uploadDesignPhoto(appt.id, itemId, uri));
    } catch (e) {
      fail(e, 'No se pudo subir la foto. Inténtalo de nuevo.');
    } finally {
      setAdding(false);
    }
  };

  const remove = (photoId: string) => {
    Alert.alert('Quitar foto', '¿Quitar esta foto de tu diseño?', [
      { text: 'Volver', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          setError(null);
          setRemoving(photoId);
          try {
            onUpdated(await deleteDesignPhoto(appt.id, itemId, photoId));
          } catch (e) {
            fail(e, 'No se pudo quitar la foto.');
          } finally {
            setRemoving(null);
          }
        },
      },
    ]);
  };

  const submitNote = async () => {
    setError(null);
    setSavingNote(true);
    try {
      onUpdated(await saveDesignNote(appt.id, itemId, note, preference));
      setSaved(true);
    } catch (e) {
      fail(e, 'No se pudo guardar la nota.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <View style={styles.editor}>
      <IconLabel icon="camera" size={18} textStyle={styles.title}>
        Tu diseño (opcional)
      </IconLabel>
      <DesignPhotoStrip
        photos={photos.map((p) => ({ key: p.id, uri: p.url, busy: removing === p.id }))}
        onAdd={(source) => void add(source)}
        onRemove={remove}
        adding={adding}
        size={64}
        title={item.serviceName}
      />
      {(photos.length > 0 || preference !== null) && (
        <DesignPreferenceChips
          value={preference}
          onChange={(v) => {
            setPreference(v);
            setSaved(false);
          }}
        />
      )}
      <Input
        label={DESIGN_FIELD_LABEL}
        value={note}
        onChangeText={(t) => {
          setNote(t);
          setSaved(false);
        }}
        maxLength={DESIGN_NOTE_MAX}
        multiline
        placeholder={DESIGN_FIELD_PLACEHOLDER}
      />
      <View style={styles.noteRow}>
        <Text style={styles.helper}>
          {note.length}/{DESIGN_NOTE_MAX}
          {saved && !noteChanged ? ' · Guardado' : ''}
        </Text>
        {noteChanged && (
          <Button title="Guardar" variant="secondary" onPress={() => void submitNote()} loading={savingNote} />
        )}
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  readOnly: { gap: 6, marginTop: 6 },
  editor: {
    gap: spacing.sm,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    backgroundColor: colors.pearl,
  },
  title: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
  noteRow2: { alignItems: 'flex-start' },
  note: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, lineHeight: typography.lineHeight.sm },
  noteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark },
});

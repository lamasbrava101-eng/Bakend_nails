import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { Button } from '@/components/ui/Button';
import type { AppointmentRecord } from '@/features/booking/types';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { saveDesignNote, uploadDesignPhoto } from './api';

/** Una foto o una nota pendiente de enviar para un servicio de la cita recién creada. */
export type DesignTask =
  | { key: string; kind: 'photo'; itemId: string; uri: string }
  | { key: string; kind: 'note'; itemId: string; note: string; preference: 'AS_PHOTO' | 'WITH_CHANGES' | null };

type TaskState = 'pending' | 'running' | 'done' | 'failed';

interface Job {
  tasks: (DesignTask & { state: TaskState; error?: string })[];
  running: boolean;
}

export interface DesignUploadProgress {
  /** Fotos (las notas no cuentan para "Subiendo diseños 2/3"). */
  photosTotal: number;
  photosDone: number;
  failed: number;
  running: boolean;
  lastError?: string;
}

interface DesignUploadState {
  /** Arranca en segundo plano (no bloquea el pago ni el contador). */
  start: (appointmentId: string, tasks: DesignTask[]) => void;
  retry: (appointmentId: string) => void;
  progress: (appointmentId: string) => DesignUploadProgress | null;
  /** Cambia en cada avance: hace que las pantallas que muestran el progreso se vuelvan a dibujar. */
  version: number;
}

const Ctx = createContext<DesignUploadState | null>(null);

/**
 * Subidas de diseños después de crear la cita. Vive en el layout de (client): sigue aunque la clienta
 * pase de "Pagar anticipo" a "Reserva lista". Una cola por cita, de a una petición a la vez.
 */
export function DesignUploadProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const jobs = useRef(new Map<string, Job>());
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const run = useCallback(
    async (appointmentId: string) => {
      const job = jobs.current.get(appointmentId);
      if (!job || job.running) return;
      job.running = true;
      bump();
      let last: AppointmentRecord | null = null;
      for (const task of job.tasks) {
        if (task.state !== 'pending') continue;
        task.state = 'running';
        bump();
        try {
          last =
            task.kind === 'photo'
              ? await uploadDesignPhoto(appointmentId, task.itemId, task.uri)
              : await saveDesignNote(appointmentId, task.itemId, task.note, task.preference);
          task.state = 'done';
          task.error = undefined;
        } catch (e) {
          task.state = 'failed';
          task.error = e instanceof ApiError ? e.message : 'No se pudo subir.';
        }
        bump();
      }
      job.running = false;
      bump();
      if (last) queryClient.setQueryData(['appointment', appointmentId], last);
      void queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
    },
    [bump, queryClient],
  );

  const start = useCallback(
    (appointmentId: string, tasks: DesignTask[]) => {
      if (tasks.length === 0) return;
      jobs.current.set(appointmentId, { tasks: tasks.map((t) => ({ ...t, state: 'pending' as const })), running: false });
      void run(appointmentId);
    },
    [run],
  );

  const retry = useCallback(
    (appointmentId: string) => {
      const job = jobs.current.get(appointmentId);
      if (!job) return;
      for (const t of job.tasks) if (t.state === 'failed') t.state = 'pending';
      void run(appointmentId);
    },
    [run],
  );

  const progress = useCallback((appointmentId: string): DesignUploadProgress | null => {
    const job = jobs.current.get(appointmentId);
    if (!job) return null;
    const photos = job.tasks.filter((t) => t.kind === 'photo');
    const failed = job.tasks.filter((t) => t.state === 'failed');
    return {
      photosTotal: photos.length,
      photosDone: photos.filter((t) => t.state === 'done').length,
      failed: failed.length,
      running: job.running,
      lastError: failed[failed.length - 1]?.error,
    };
  }, []);

  // `progress` lee el ref; el valor del contexto cambia en cada bump para que las pantallas se actualicen.
  const value = useMemo<DesignUploadState>(() => ({ start, retry, progress, version }), [start, retry, progress, version]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDesignUploads(): DesignUploadState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDesignUploads debe usarse dentro de DesignUploadProvider');
  return ctx;
}

/** Aviso de progreso: "Subiendo diseños 2/3", "Diseños enviados" o error con "Reintentar". */
export function DesignUploadBanner({ appointmentId }: { appointmentId: string }) {
  const uploads = useDesignUploads();
  const p = uploads.progress(appointmentId);
  if (!p) return null;
  const done = !p.running && p.failed === 0;
  return (
    <View style={[styles.box, p.failed > 0 && !p.running ? styles.boxError : done ? styles.boxOk : null]}>
      <View style={styles.row}>
        {p.running && <ActivityIndicator color={colors.gold} />}
        <Text style={styles.text}>
          {p.running
            ? p.photosTotal > 0
              ? `Subiendo diseños ${Math.min(p.photosDone + 1, p.photosTotal)}/${p.photosTotal}…`
              : 'Guardando cómo quieres tu diseño…'
            : p.failed > 0
              ? `No se pudo enviar ${p.failed === 1 ? 'un diseño' : `${p.failed} diseños`}.`
              : '📸 Tus diseños ya los puede ver tu manicurista.'}
        </Text>
      </View>
      {!p.running && p.failed > 0 && (
        <>
          {!!p.lastError && <Text style={styles.helper}>{p.lastError}</Text>}
          <Button title="Reintentar" variant="secondary" onPress={() => uploads.retry(appointmentId)} />
          <Text style={styles.helper}>Puedes seguir con el pago: también puedes agregarlos luego en Mis citas.</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.pearl,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  boxOk: { backgroundColor: '#EAF6EE', borderColor: '#9FD3AE' },
  boxError: { backgroundColor: '#FFF7ED', borderColor: '#E6B17E' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted },
});

/** Tareas de subida de la cita recién creada: cada servicio del carrito va a SU ítem (mismo serviceId). */
export function designTasksFor(
  appt: AppointmentRecord,
  cartItems: {
    serviceId: string;
    designPhotos: { key: string; uri: string }[];
    designNote: string;
    designPreference: 'AS_PHOTO' | 'WITH_CHANGES' | null;
  }[],
): DesignTask[] {
  const tasks: DesignTask[] = [];
  for (const c of cartItems) {
    const itemId = appt.items?.find((i) => i.serviceId === c.serviceId)?.id;
    if (!itemId) continue; // API anterior sin ids de ítem: no hay dónde subir
    // La opción solo cuenta si subió fotos (los chips solo se muestran con al menos una)
    const preference = c.designPhotos.length > 0 ? c.designPreference : null;
    if (c.designNote.trim() || preference) {
      tasks.push({ key: `${itemId}-note`, kind: 'note', itemId, note: c.designNote.trim(), preference });
    }
    for (const p of c.designPhotos) tasks.push({ key: `${itemId}-${p.key}`, kind: 'photo', itemId, uri: p.uri });
  }
  return tasks;
}

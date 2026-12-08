import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { GoldIcon } from '@/components/icons/GoldIcon';
import type { AppointmentRecord } from '@/features/booking/types';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { saveDesignNote, uploadDesignPhoto } from './api';
import type { DesignTask } from './tasks';

export { designTasksFor, type DesignTask } from './tasks';

type TaskState = 'pending' | 'running' | 'done' | 'failed';

interface Job {
  tasks: (DesignTask & { state: TaskState; error?: string })[];
  running: boolean;
}

export interface DesignUploadProgress {
  /** Fotos (las notas no cuentan para "Subiendo diseños 2/3"). */
  photosTotal: number;
  photosDone: number;
  running: boolean;
  /** Qué falló, con su servicio: "Foto 2 de Soft Gel Largo" + motivo. */
  failures: { label: string; error: string }[];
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

function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'No se pudo enviar. Revisa tu conexión.';
}

/**
 * Subidas de diseños después de crear la cita. Vive en el layout de (client): sigue aunque la clienta
 * pase de "Pagar anticipo" a "Reserva lista". Una cola por cita, de a una petición a la vez; cada foto
 * va al ítem de su propio servicio.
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
          task.error = errorText(e);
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
    return {
      photosTotal: photos.length,
      photosDone: photos.filter((t) => t.state === 'done').length,
      running: job.running,
      failures: job.tasks.filter((t) => t.state === 'failed').map((t) => ({ label: t.label, error: t.error ?? '' })),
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

/** Aviso de progreso: "Subiendo diseños 2/3", "Diseños enviados" o qué falló (foto y servicio) con "Reintentar". */
export function DesignUploadBanner({ appointmentId }: { appointmentId: string }) {
  const uploads = useDesignUploads();
  const p = uploads.progress(appointmentId);
  if (!p) return null;
  const failed = p.failures.length;
  const done = !p.running && failed === 0;
  return (
    <View style={[styles.box, failed > 0 && !p.running ? styles.boxError : done ? styles.boxOk : null]}>
      <View style={styles.row}>
        {p.running && <ActivityIndicator color={colors.gold} />}
        {done && <GoldIcon name="camera" size={18} />}
        <Text style={styles.text}>
          {p.running
            ? p.photosTotal > 0
              ? `Subiendo diseños ${Math.min(p.photosDone + 1, p.photosTotal)}/${p.photosTotal}…`
              : 'Guardando cómo quieres tu diseño…'
            : failed > 0
              ? failed === 1
                ? 'No se pudo enviar 1 parte de tu diseño:'
                : `No se pudieron enviar ${failed} partes de tu diseño:`
              : 'Tus diseños ya los puede ver tu manicurista.'}
        </Text>
      </View>
      {!p.running && failed > 0 && (
        <>
          {p.failures.map((f, i) => (
            <Text key={`${f.label}-${i}`} style={styles.failure}>
              • {f.label}: {f.error}
            </Text>
          ))}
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
  failure: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text, lineHeight: typography.lineHeight.sm },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted },
});

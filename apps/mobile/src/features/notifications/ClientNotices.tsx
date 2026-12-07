import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { goToClientTab } from '@/lib/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { toStudio } from '@/features/cart/ui';
import { getNotifications } from '@/lib/appointmentNotifications';
import { appointmentIdFromPush, registerForPushNotifications } from '@/lib/pushNotifications';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';
import { getMyNotices, markNoticesSeen, type ClientNotice } from './api';

/** Sin push (Expo Go) el aviso llega al volver a la app, al entrar a Citas o, con la app abierta, en este intervalo. */
const POLL_MS = 60_000;
export const NOTICES_KEY = ['my-notifications'] as const;

interface NoticesState {
  notices: ClientNotice[];
  unseenCount: number;
  hasUnseen: (appointmentId: string) => boolean;
  /** Al abrir la cita: el aviso queda visto en la BD y no se repite. */
  markSeen: (appointmentId: string) => void;
  refresh: () => void;
}

const Ctx = createContext<NoticesState | null>(null);

export function noticeText(n: ClientNotice): { title: string; body: string } {
  if (n.kind === 'REJECTED') return { title: 'Tu comprobante no fue aprobado.', body: 'Revisa tu cita.' };
  const start = toStudio(n.appointment.startAt);
  const when = start.isValid ? start.toFormat('ccc d LLL HH:mm') : '';
  return { title: '¡Tu cita fue confirmada!', body: [n.appointment.services.join(' + '), when].filter(Boolean).join(' · ') };
}

export function openAppointment(appointmentId: string) {
  goToClientTab('appointments', { open: appointmentId });
}

/**
 * Fase 4.7: avisos de la clienta. Vive en el layout de (client).
 *  - Refresca avisos y "Mis citas" al volver la app a primer plano.
 *  - Fuera de Expo Go: registra el push token y abre la cita al tocar la notificación.
 */
export function ClientNoticesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isClient = user?.role === 'CLIENT';
  const queryClient = useQueryClient();
  const [active, setActive] = useState(AppState.currentState === 'active');

  const query = useQuery({
    queryKey: NOTICES_KEY,
    queryFn: getMyNotices,
    enabled: isClient,
    staleTime: 0,
    refetchInterval: active ? POLL_MS : false,
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
    void queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
  }, [queryClient]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  // Push (solo APK / development build): registrar token y abrir la cita al tocar la notificación
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!isClient) return;
    void registerForPushNotifications();
    const Notifications = getNotifications();
    if (!Notifications) return;
    const open = (response: { notification: { request: { identifier: string; content: { data?: unknown } } } }) => {
      const reqId = response.notification.request.identifier;
      if (handled.current.has(reqId)) return;
      handled.current.add(reqId);
      const apptId = appointmentIdFromPush(response.notification.request.content.data);
      if (!apptId) return;
      refresh();
      openAppointment(apptId);
    };
    const received = Notifications.addNotificationReceivedListener(() => refresh());
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    // App abierta desde la notificación estando cerrada
    void Notifications.getLastNotificationResponseAsync().then((r) => r && open(r)).catch(() => undefined);
    return () => {
      received.remove();
      tapped.remove();
    };
  }, [isClient, refresh]);

  const notices = useMemo(() => query.data ?? [], [query.data]);
  const markSeen = useCallback(
    (appointmentId: string) => {
      if (!notices.some((n) => n.appointmentId === appointmentId)) return;
      // Se quita al instante de la pantalla; la API lo guarda
      queryClient.setQueryData<ClientNotice[]>(NOTICES_KEY, (prev) => (prev ?? []).filter((n) => n.appointmentId !== appointmentId));
      void markNoticesSeen(appointmentId)
        .catch(() => undefined)
        .finally(() => void queryClient.invalidateQueries({ queryKey: NOTICES_KEY }));
    },
    [notices, queryClient],
  );

  const value = useMemo<NoticesState>(
    () => ({
      notices,
      unseenCount: notices.length,
      hasUnseen: (id) => notices.some((n) => n.appointmentId === id),
      markSeen,
      refresh,
    }),
    [notices, markSeen, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClientNotices(): NoticesState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useClientNotices debe usarse dentro de ClientNoticesProvider');
  return ctx;
}

/** Aviso flotante sobre las pestañas: se toca para abrir la cita; la X lo oculta solo por ahora. */
export function ClientNoticeBanner() {
  const { notices } = useClientNotices();
  const [hidden, setHidden] = useState<string[]>([]);
  const notice = notices.find((n) => !hidden.includes(n.id));
  if (!notice) return null;
  const { title, body } = noticeText(notice);
  const confirmed = notice.kind === 'CONFIRMED';
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <Pressable
        onPress={() => openAppointment(notice.appointmentId)}
        style={[styles.card, confirmed ? styles.ok : styles.warn]}
        accessibilityRole="button"
        accessibilityLabel={`${title} ${body}. Ver cita`}
      >
        <GoldIcon name={confirmed ? 'party' : 'bell'} size={26} tone={confirmed ? 'gold' : 'plain'} color="#8A4B12" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.title, { color: confirmed ? '#1F6B3A' : '#8A4B12' }]}>{title}</Text>
          <Text style={styles.body}>{body}</Text>
          <Text style={styles.link}>Ver mi cita ›</Text>
        </View>
        <Pressable onPress={() => setHidden((h) => [...h, notice.id])} hitSlop={12} accessibilityLabel="Ocultar aviso">
          <GoldIcon name="close" size={18} tone="plain" color={colors.textMuted} style={styles.close} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: 80 },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    ...shadow.soft,
  },
  ok: { backgroundColor: '#EAF6EE', borderColor: '#9FD3AE' },
  warn: { backgroundColor: '#FFF7ED', borderColor: '#E6B17E' },
  title: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md },
  body: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text },
  link: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.gold, marginTop: 2 },
  close: { margin: 2 },
});

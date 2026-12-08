import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { getAdminClients, getMe, type AdminClient, type AdminClientHistoryItem } from '@/features/profile/api';
import { colors, radius, shadow, spacing, typography, cardStyle, centerText } from '@/theme/theme';

function fullName(c: AdminClient): string {
  const name = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
  return name || c.email || 'Clienta';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Pendiente de pago';
    case 'CONFIRMED':
      return 'Confirmada';
    case 'COMPLETED':
      return 'Completada';
    case 'CANCELLED':
      return 'Cancelada';
    case 'EXPIRED':
      return 'Expirada';
    default:
      return status;
  }
}

function historyDetails(item: AdminClientHistoryItem): string {
  const parts: string[] = [];
  parts.push(`Largo: ${item.lengthName || item.length}`);
  if (item.addons && item.addons.length > 0) parts.push(`Adicionales: ${item.addons.join(', ')}`);
  parts.push(item.withRemoval ? 'Con retiro' : 'Sin retiro');
  if (item.attendedShift) parts.push(`Turno atendido: ${item.attendedShift}`);
  return parts.join(' · ');
}

export default function ClientsScreen() {
  const { user, loading: authLoading, updateUser } = useAuth();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const roleFromUser = String(user?.role ?? '').toUpperCase();
  const isStaffFromUser = roleFromUser === 'ADMIN' || roleFromUser === 'MANICURIST';

  const meQuery = useQuery({
    queryKey: ['me', 'clients-access'],
    queryFn: getMe,
    enabled: !authLoading && !!user && !isStaffFromUser,
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (meQuery.data && String(meQuery.data.role ?? '').toUpperCase() !== roleFromUser) {
      void updateUser(meQuery.data);
    }
  }, [meQuery.data, roleFromUser, updateUser]);

  const effectiveRole = String(meQuery.data?.role ?? user?.role ?? '').toUpperCase();
  const isStaff = effectiveRole === 'ADMIN' || effectiveRole === 'MANICURIST';
  const resolvingAccess = authLoading || (!!user && !isStaffFromUser && (meQuery.isLoading || meQuery.isFetching));

  const clientsQuery = useQuery({
    queryKey: ['admin', 'clients'],
    queryFn: getAdminClients,
    enabled: isStaff && !resolvingAccess,
  });

  const clients = clientsQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => {
      const name = fullName(c).toLowerCase();
      const email = (c.email || '').toLowerCase();
      const phone = (c.phone || '').toLowerCase();
      return name.includes(q) || email.includes(q) || phone.includes(q);
    });
  }, [clients, search]);

  const selected = useMemo(
    () => (selectedId ? clients.find((c) => c.id === selectedId) ?? null : null),
    [clients, selectedId],
  );

  if (resolvingAccess) {
    return (
      <Screen scroll={false}>
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={colors.gold} />
          <Text style={styles.helper}>Verificando acceso y cargando tu sesión…</Text>
        </View>
      </Screen>
    );
  }

  if (!isStaff) {
    return (
      <Screen>
        <View style={styles.deniedCard}>
          <Text style={styles.deniedTitle}>Acceso restringido</Text>
          <Text style={styles.helper}>Esta sección es exclusiva para Administración y Manicurista.</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={[styles.eyebrow, centerText]}>Administración · Clientas</Text>
        <Text style={[styles.title, centerText]}>Clientas registradas</Text>
        <Text style={[styles.subtitle, centerText]}>
          Consulta datos de contacto, alergias declaradas y el historial de servicios/sistemas elegidos por cada clienta.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Buscar clienta</Text>
        <Input
          label="Nombre, correo o teléfono"
          value={search}
          onChangeText={setSearch}
          placeholder="Ej. María, correo o 09..."
          autoCapitalize="none"
        />
      </View>

      {clientsQuery.isLoading ? (
        <View style={styles.card}><Text style={styles.helper}>Cargando clientas…</Text></View>
      ) : clientsQuery.isError ? (
        <View style={styles.card}><Text style={styles.error}>No se pudo cargar la lista de clientas.</Text></View>
      ) : filtered.length === 0 ? (
        <View style={styles.card}><Text style={[styles.helper, { textAlign: 'center' }]}>No se encontraron clientas.</Text></View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Listado</Text>
          <View style={{ gap: spacing.sm }}>
            {filtered.map((c) => {
              const active = c.id === selectedId;
              return (
                <Pressable key={c.id} onPress={() => setSelectedId(active ? null : c.id)} style={[styles.clientRow, active && styles.clientRowActive]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.clientName}>{fullName(c)}</Text>
                    <Text style={styles.clientMeta}>{c.email || 'Sin correo'} · {c.phone || 'Sin teléfono'}</Text>
                  </View>
                  <View style={styles.countPill}>
                    <Text style={styles.countPillText}>{c.totalAppointments ?? 0} citas</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {selected && (
        <View style={styles.detailCard}>
          <View style={styles.detailHeader}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.detailName}>{fullName(selected)}</Text>
              <Text style={styles.detailMeta}>Correo: {selected.email || '-'}</Text>
              <Text style={styles.detailMeta}>Teléfono: {selected.phone || '-'}</Text>
            </View>
            <Button title="Cerrar" variant="ghost" onPress={() => setSelectedId(null)} style={styles.closeBtn} />
          </View>

          <View style={styles.alertBox}>
            <Text style={styles.alertTitle}>Alergias declaradas</Text>
            <Text style={styles.alertText}>
              {selected.allergies?.trim() ? selected.allergies : 'Sin alergias registradas.'}
            </Text>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{selected.totalAppointments ?? 0}</Text>
              <Text style={styles.statLabel}>Servicios agendados</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{selected.confirmedOrCompletedCount ?? 0}</Text>
              <Text style={styles.statLabel}>Confirmadas / Completadas</Text>
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Text style={styles.sectionTitle}>Historial de sistemas/servicios elegidos</Text>
            {(selected.history?.length ?? 0) === 0 ? (
              <Text style={styles.helper}>Esta clienta aún no tiene citas registradas.</Text>
            ) : (
              selected.history!.map((item) => (
                <View key={item.id} style={styles.historyItem}>
                  <View style={styles.historyTop}>
                    <Text style={styles.historyDate}>{item.date} · {item.startTime} - {item.endTime}</Text>
                    <View style={styles.statusBadge}><Text style={styles.statusBadgeText}>{statusLabel(item.status)}</Text></View>
                  </View>
                  <Text style={styles.historyService}>{item.serviceName}</Text>
                  <Text style={styles.historyMeta}>{historyDetails(item)}</Text>
                  {item.workNotes?.trim() ? (
                    <View style={styles.workNoteBox}>
                      <Text style={styles.workNoteLabel}>Trabajo realizado</Text>
                      <Text style={styles.workNoteText}>{item.workNotes}</Text>
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  eyebrow: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
    marginTop: 2,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 6,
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
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: typography.lineHeight.sm,
  },
  error: {
    color: colors.dangerDark,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
  },
  clientRowActive: {
    borderColor: colors.gold,
    backgroundColor: '#F8F3EC',
  },
  clientName: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  clientMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.pearl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  countPillText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
    color: colors.cacao,
  },
  detailCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.gold,
    marginBottom: spacing.xl,
    gap: spacing.md,
    ...shadow.soft,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  detailName: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  detailMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
  },
  closeBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
  },
  alertBox: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E6B17E',
    gap: 4,
  },
  alertTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  alertText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.gold,
  },
  statLabel: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
    textAlign: 'center',
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  historyItem: {
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: 4,
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  historyDate: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.xs,
    color: colors.textMuted,
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.pearl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  statusBadgeText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xxs,
    color: colors.cacao,
  },
  historyService: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  historyMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  workNoteBox: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderGoldSoft,
    gap: 2,
  },
  workNoteLabel: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.xs,
    color: colors.cacao,
  },
  workNoteText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
  deniedCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  deniedTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.lg,
    color: colors.cacao,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
});

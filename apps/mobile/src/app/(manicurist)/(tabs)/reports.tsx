import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { env } from '@/config/env';
import { ApiError } from '@/api/client';
import { getCashReport, type AppointmentStatusKey } from '@/features/reports/api';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const STATUS_ROWS: { key: AppointmentStatusKey; label: string }[] = [
  { key: 'COMPLETED', label: 'Completadas' },
  { key: 'CONFIRMED', label: 'Confirmadas' },
  { key: 'PENDING_PAYMENT', label: 'Pendientes de pago' },
  { key: 'CANCELLED', label: 'Canceladas' },
  { key: 'EXPIRED', label: 'Expiradas' },
];

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

function citas(n: number): string {
  return n === 1 ? '1 cita' : `${n} citas`;
}

/** Mes del estudio (hora de Ecuador). offset 0 = mes actual, -1 = anterior… */
function monthRange(offset: number) {
  const month = DateTime.now().setZone(env.studioTimeZone).startOf('month').plus({ months: offset });
  const label = month.setLocale('es').toFormat('LLLL yyyy');
  return {
    from: month.toISODate() as string,
    to: month.endOf('month').toISODate() as string,
    label: label.charAt(0).toUpperCase() + label.slice(1),
  };
}

export default function ReportsScreen() {
  const { user } = useAuth();
  const isAdmin = String(user?.role ?? '').toUpperCase() === 'ADMIN';
  const [offset, setOffset] = useState(0);
  const range = useMemo(() => monthRange(offset), [offset]);

  const query = useQuery({
    queryKey: ['reports', 'cash', range.from, range.to],
    queryFn: () => getCashReport(range.from, range.to),
    enabled: isAdmin,
    staleTime: 30_000,
  });

  if (!isAdmin) {
    return (
      <Screen>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Acceso exclusivo para Administración</Text>
          <Text style={styles.helper}>El resumen de ingresos solo está disponible para la administradora del estudio.</Text>
        </View>
      </Screen>
    );
  }

  const data = query.data;

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.gold} />
      }
    >
      <Text style={styles.title}>Resumen de ingresos</Text>

      <View style={styles.monthNav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mes anterior"
          onPress={() => setOffset((o) => o - 1)}
          style={styles.navButton}
        >
          <Text style={styles.navText}>‹</Text>
        </Pressable>
        <Text style={styles.monthLabel}>{range.label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mes siguiente"
          onPress={() => setOffset((o) => Math.min(0, o + 1))}
          disabled={offset >= 0}
          style={[styles.navButton, offset >= 0 && styles.navDisabled]}
        >
          <Text style={styles.navText}>›</Text>
        </Pressable>
      </View>
      {offset !== 0 ? (
        <Button title="Volver al mes actual" variant="ghost" onPress={() => setOffset(0)} style={{ marginBottom: spacing.md }} />
      ) : null}

      {query.isLoading ? (
        <ActivityIndicator size="large" color={colors.gold} style={{ marginTop: spacing.xxl }} />
      ) : query.isError || !data ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>No se pudo cargar el resumen</Text>
          <Text style={styles.helper}>
            {query.error instanceof ApiError ? query.error.message : 'Revisa tu conexión e inténtalo de nuevo.'}
          </Text>
          <Button title="Reintentar" variant="secondary" onPress={() => void query.refetch()} style={{ marginTop: spacing.md }} />
        </View>
      ) : (
        <>
          <View style={[styles.card, styles.amountCard]}>
            <Text style={styles.amountLabel}>Depósitos recibidos</Text>
            <Text style={styles.amount}>{money(data.deposits.total)}</Text>
            <Text style={styles.helper}>{citas(data.deposits.count)} confirmadas o completadas</Text>
          </View>

          <View style={[styles.card, styles.amountCard]}>
            <Text style={styles.amountLabel}>Servicios completados</Text>
            <Text style={styles.amount}>{money(data.completedServices.total)}</Text>
            <Text style={styles.helper}>Precio total de {citas(data.completedServices.count)} completadas</Text>
          </View>

          <Text style={styles.note}>
            Son dos montos distintos y no se suman: el depósito es el anticipo de cada reserva y el
            precio del servicio es el total cotizado de la cita.
          </Text>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Citas del mes ({data.appointments.total})</Text>
            {STATUS_ROWS.map((s) => (
              <View key={s.key} style={styles.statusRow}>
                <Text style={styles.statusLabel}>{s.label}</Text>
                <Text style={styles.statusCount}>{data.appointments.byStatus[s.key] ?? 0}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.note}>Las citas se cuentan por su fecha y hora en Ecuador.</Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
    marginBottom: spacing.lg,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.md,
  },
  navButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navDisabled: {
    opacity: 0.3,
  },
  navText: {
    fontSize: 26,
    color: colors.gold,
    fontFamily: typography.fontFamily.sansBold,
  },
  monthLabel: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.lg,
    color: colors.cacao,
  },
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    padding: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.soft,
  },
  amountCard: {
    alignItems: 'flex-start',
  },
  amountLabel: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  amount: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.hero,
    color: colors.cacao,
    marginVertical: spacing.xs,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
    marginBottom: spacing.sm,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textSoft,
  },
  note: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textSoft,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  statusLabel: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
  },
  statusCount: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
});

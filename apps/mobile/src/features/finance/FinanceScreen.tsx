import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { GoldIcon, type IconName } from '@/components/icons/GoldIcon';
import { useAuth } from '@/auth/AuthContext';
import { env } from '@/config/env';
import { ApiError } from '@/api/client';
import { getCashReport, type AppointmentStatusKey } from '@/features/reports/api';
import { colors, radius, spacing, typography, cardStyle, centerText } from '@/theme/theme';
import { CATEGORY_LABEL, EXPENSE_CATEGORIES, getFinance, type FinanceEntry, type FinanceKind } from './api';
import { FinanceEntryModal } from './FinanceEntryModal';

const STATUS_ROWS: { key: AppointmentStatusKey; label: string }[] = [
  { key: 'COMPLETED', label: 'Atendidas' },
  { key: 'CONFIRMED', label: 'Confirmadas' },
  { key: 'PENDING_PAYMENT', label: 'Pendientes de pago' },
  { key: 'CANCELLED', label: 'Canceladas' },
  { key: 'EXPIRED', label: 'Expiradas' },
];

export function money(n: number): string {
  const sign = n < 0 ? '−' : '';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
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

function shortDate(iso: string): string {
  return DateTime.fromISO(iso).setLocale('es').toFormat('d LLL');
}

type ModalState = { kind: FinanceKind; entry: FinanceEntry | null } | null;

/** Finanzas de la Administradora: ingresos, egresos, balance y citas del mes. */
export function FinanceScreen() {
  const { user } = useAuth();
  const isAdmin = String(user?.role ?? '').toUpperCase() === 'ADMIN';
  const [offset, setOffset] = useState(0);
  const [modal, setModal] = useState<ModalState>(null);
  const range = useMemo(() => monthRange(offset), [offset]);
  // Ingresos y Egresos una debajo de otra con la letra del sistema agrandada o en un celular angosto
  const { fontScale, width } = useWindowDimensions();
  const stackCards = fontScale > 1.15 || width < 360;

  const query = useQuery({
    queryKey: ['finance', range.from, range.to],
    queryFn: () => getFinance(range.from, range.to),
    enabled: isAdmin,
    staleTime: 30_000,
  });
  // "Citas del mes": cantidad por estado, del resumen de caja del mismo mes
  const cashQuery = useQuery({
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
          <Text style={styles.helper}>Las finanzas solo están disponibles para la administradora del estudio.</Text>
        </View>
      </Screen>
    );
  }

  const data = query.data;
  const refreshing = query.isRefetching || cashQuery.isRefetching;

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void query.refetch();
            void cashQuery.refetch();
          }}
          tintColor={colors.gold}
        />
      }
    >
      <Text style={[styles.title, centerText]}>Finanzas</Text>

      <View style={styles.monthNav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" onPress={() => setOffset((o) => o - 1)} style={styles.navButton}>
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
          <Text style={styles.cardTitle}>No se pudieron cargar las finanzas</Text>
          <Text style={styles.helper}>
            {query.error instanceof ApiError ? query.error.message : 'Revisa tu conexión e inténtalo de nuevo.'}
          </Text>
          <Button title="Reintentar" variant="secondary" onPress={() => void query.refetch()} style={{ marginTop: spacing.md }} />
        </View>
      ) : (
        <>
          {/* Tarjetas grandes */}
          <View style={stackCards ? styles.stack : styles.row}>
            <BigCard icon="wallet" label="Ingresos" amount={data.income.total} />
            <BigCard icon="cart" label="Egresos" amount={data.expenses.total} />
          </View>
          <View style={[styles.card, styles.balanceCard, data.balance >= 0 ? styles.balancePositive : styles.balanceNegative]}>
            <View style={styles.cardHead}>
              <GoldIcon name="chart" size={22} />
              <Text style={styles.amountLabel}>Balance del mes</Text>
            </View>
            <Text style={[styles.amount, { color: data.balance >= 0 ? colors.success : colors.dangerDark }]}>{money(data.balance)}</Text>
            <Text style={styles.helper}>Ingresos menos egresos</Text>
          </View>
          <View style={[styles.card, styles.depositCard]}>
            <Text style={styles.amountLabel}>Anticipos recibidos</Text>
            <Text style={styles.depositAmount}>{money(data.pendingDeposits.total)}</Text>
            <Text style={styles.helper}>
              De {data.pendingDeposits.count === 1 ? '1 cita confirmada' : `${data.pendingDeposits.count} citas confirmadas`} que aún no se
              atienden. Pasan a ingresos cuando la cita se marca como atendida.
            </Text>
          </View>

          {/* Ingresos */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Text style={styles.cardTitle}>Ingresos</Text>
              <Text style={styles.sectionTotal}>{money(data.income.total)}</Text>
            </View>
            <Text style={styles.helper}>
              Citas atendidas {money(data.income.appointments.total)} · Sin cita {money(data.income.walkIns.total)}
            </Text>
            <Button
              title="+ Clienta sin cita"
              variant="secondary"
              onPress={() => setModal({ kind: 'WALK_IN', entry: null })}
              style={{ marginVertical: spacing.md }}
            />
            {data.incomeItems.length === 0 ? (
              <Text style={styles.empty}>Aún no hay ingresos este mes.</Text>
            ) : (
              data.incomeItems.map((i) => {
                const walkIn = i.source === 'WALK_IN';
                const body = (
                  <>
                    <View style={{ flex: 1 }}>
                      <View style={styles.itemTitleRow}>
                        <Text style={styles.itemTitle}>
                          {i.clientName || (walkIn ? 'Clienta' : 'Cita')}
                        </Text>
                        {walkIn && <Text style={styles.badge}>Sin cita</Text>}
                      </View>
                      <Text style={styles.itemMeta}>
                        {shortDate(i.date)}
                        {i.description ? ` · ${i.description}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.itemAmount}>{money(i.amount)}</Text>
                  </>
                );
                return walkIn && i.entry ? (
                  <Pressable
                    key={`w-${i.id}`}
                    accessibilityRole="button"
                    accessibilityHint="Editar o borrar"
                    onPress={() => setModal({ kind: 'WALK_IN', entry: i.entry ?? null })}
                    style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                  >
                    {body}
                  </Pressable>
                ) : (
                  <View key={`a-${i.id}`} style={styles.item}>
                    {body}
                  </View>
                );
              })
            )}
          </View>

          {/* Egresos */}
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <Text style={styles.cardTitle}>Egresos</Text>
              <Text style={styles.sectionTotal}>{money(data.expenses.total)}</Text>
            </View>
            <View style={styles.categoryGrid}>
              {EXPENSE_CATEGORIES.map((c) => (
                <View key={c.key} style={styles.categoryCell}>
                  <Text style={styles.categoryLabel}>{c.label}</Text>
                  <Text style={styles.categoryAmount}>{money(data.expenses.byCategory[c.key] ?? 0)}</Text>
                </View>
              ))}
            </View>
            <Button
              title="+ Egreso"
              variant="secondary"
              onPress={() => setModal({ kind: 'EXPENSE', entry: null })}
              style={{ marginVertical: spacing.md }}
            />
            {data.expenseItems.length === 0 ? (
              <Text style={styles.empty}>Aún no hay egresos este mes.</Text>
            ) : (
              data.expenseItems.map((e) => (
                <Pressable
                  key={e.id}
                  accessibilityRole="button"
                  accessibilityHint="Editar o borrar"
                  onPress={() => setModal({ kind: 'EXPENSE', entry: e })}
                  style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                >
                  <View style={{ flex: 1 }}>
                    {/* Primero lo que se compró; los egresos guardados antes no lo tienen y muestran la categoría */}
                    <Text style={styles.itemTitle}>
                      {e.itemName ?? (e.category ? CATEGORY_LABEL[e.category] : 'Egreso')}
                      {e.quantity ? ` × ${e.quantity}` : ''}
                    </Text>
                    <Text style={styles.itemMeta}>
                      {e.itemName && e.category ? `${CATEGORY_LABEL[e.category]} · ` : ''}
                      {shortDate(e.date)}
                      {e.storeName ? ` · ${e.storeName}` : ''}
                      {e.note ? ` · ${e.note}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.itemAmount, { color: colors.dangerDark }]}>{money(-e.amount)}</Text>
                </Pressable>
              ))
            )}
            <Text style={styles.note}>El inventario se lleva aparte y no se suma solo aquí.</Text>
          </View>

          {/* Citas del mes */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Citas del mes{cashQuery.data ? ` (${cashQuery.data.appointments.total})` : ''}</Text>
            {cashQuery.isLoading ? (
              <ActivityIndicator color={colors.gold} />
            ) : cashQuery.isError || !cashQuery.data ? (
              <Text style={styles.helper}>No se pudo cargar. Desliza hacia abajo para reintentar.</Text>
            ) : (
              STATUS_ROWS.map((s) => (
                <View key={s.key} style={styles.statusRow}>
                  <Text style={styles.statusLabel}>{s.label}</Text>
                  <Text style={styles.statusCount}>{cashQuery.data.appointments.byStatus[s.key] ?? 0}</Text>
                </View>
              ))
            )}
          </View>

          <Text style={styles.note}>Las citas cuentan por su fecha y hora en Ecuador.</Text>
        </>
      )}

      {modal ? (
        <FinanceEntryModal
          key={`${modal.kind}-${modal.entry?.id ?? 'new'}`}
          visible
          kind={modal.kind}
          entry={modal.entry}
          onClose={() => setModal(null)}
        />
      ) : null}
    </Screen>
  );
}

function BigCard({ icon, label, amount }: { icon: IconName; label: string; amount: number }) {
  return (
    <View style={[styles.card, styles.bigCard]}>
      <View style={styles.cardHead}>
        <GoldIcon name={icon} size={20} />
        <Text style={styles.amountLabel}>{label}</Text>
      </View>
      <Text style={styles.bigAmount}>
        {money(amount)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, color: colors.cacao, marginBottom: spacing.lg },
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
  navButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  navDisabled: { opacity: 0.3 },
  navText: { fontSize: typography.size.xxl, lineHeight: typography.lineHeight.xxl, color: colors.gold, fontFamily: typography.fontFamily.sansBold },
  monthLabel: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.lg, color: colors.cacao },
  row: { flexDirection: 'row', gap: spacing.md },
  card: {
    ...cardStyle,
  },
  bigCard: { flex: 1, alignItems: 'center' },
  stack: { flexDirection: 'column' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bigAmount: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xxl, lineHeight: typography.lineHeight.xxl, color: colors.cacao, marginTop: spacing.sm, textAlign: 'center' },
  balanceCard: { borderWidth: 1.5 },
  balancePositive: { borderColor: colors.success, backgroundColor: colors.successBg },
  balanceNegative: { borderColor: colors.danger, backgroundColor: '#FDECEC' },
  depositCard: { backgroundColor: colors.warningBg },
  depositAmount: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao, marginVertical: spacing.xs },
  amountLabel: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.textMuted },
  amount: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.hero, marginVertical: spacing.xs },
  cardTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao, marginBottom: spacing.sm, textAlign: 'center', lineHeight: typography.lineHeight.md, },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  sectionTotal: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.lg, color: colors.cacao },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textSoft, lineHeight: typography.lineHeight.sm },
  empty: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textSoft, textAlign: 'center', paddingVertical: spacing.md },
  note: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textSoft, marginVertical: spacing.sm, paddingHorizontal: spacing.xs },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    minHeight: 52,
  },
  pressed: { opacity: 0.6 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemTitle: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, lineHeight: typography.lineHeight.sm, color: colors.cacao, flexShrink: 1 },
  itemMeta: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, lineHeight: typography.lineHeight.xs, color: colors.textSoft, marginTop: 2 },
  itemAmount: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, lineHeight: typography.lineHeight.sm, color: colors.cacao, flexShrink: 0 },
  badge: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.xs,
    color: colors.cacao,
    backgroundColor: colors.nude,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  categoryCell: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: colors.cream,
    borderRadius: radius.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryLabel: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted },
  categoryAmount: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  statusLabel: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text },
  statusCount: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, color: colors.cacao },
});

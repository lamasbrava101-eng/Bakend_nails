import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { goToClientTab } from '@/lib/navigation';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import { getEffects, getLengths } from '@/features/catalog/api';
import { AREA_LABELS } from '@/features/catalog/types';
import { getStudioConfig } from '@/features/booking/api';
import { MAX_CART_ITEMS, useCart } from '@/features/cart/CartContext';
import { useCartQuote } from '@/features/cart/useCartQuote';
import { Row, formatRange, ui } from '@/features/cart/ui';
import { ApiError } from '@/api/client';
import { formatMoney } from '@/lib/format';
import { DesignPhotoStrip } from '@/features/design/DesignPhotoStrip';
import { DesignPreferenceTag } from '@/features/design/preference';
import { colors, radius, spacing, typography } from '@/theme/theme';

export default function CartScreen() {
  const cart = useCart();
  const quote = useCartQuote();
  const lengthsQuery = useQuery({ queryKey: ['catalog', 'lengths'], queryFn: getLengths });
  const effectsQuery = useQuery({ queryKey: ['catalog', 'effects'], queryFn: getEffects });
  const studioQuery = useQuery({ queryKey: ['studio-config'], queryFn: getStudioConfig, staleTime: 60_000 });

  const lengthLabel = (code?: string) => lengthsQuery.data?.find((l) => l.code === code)?.label ?? code ?? '';
  const effectName = (id: string) => effectsQuery.data?.find((e) => e.id === id)?.name ?? 'Adicional';
  const deposit = Number(studioQuery.data?.depositAmount) > 0 ? Number(studioQuery.data?.depositAmount) : 5;
  const window = studioQuery.data?.paymentWindowMin ?? 15;

  if (cart.count === 0) {
    return (
      <Screen scroll={false}>
        <View style={[ui.card, { alignItems: 'center' }]}>
          <Text style={ui.sectionTitle}>Tu carrito está vacío</Text>
          <Text style={[ui.helper, { textAlign: 'center' }]}>
            Agrega hasta {MAX_CART_ITEMS} servicios desde el catálogo para reservarlos en una sola cita.
          </Text>
          <Button title="Ir al catálogo" onPress={() => goToClientTab('catalog')} />
        </View>
      </Screen>
    );
  }

  const q = quote.data;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen>
        <Text style={[ui.helper, { marginBottom: spacing.md }]}>
          {cart.count} de {MAX_CART_ITEMS} servicios. Se hacen uno tras otro en la misma cita.
        </Text>

        <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
          {cart.items.map((item) => {
            const quoted = q?.items.find((i) => i.serviceId === item.serviceId);
            return (
              <View key={item.serviceId} style={[ui.card, styles.itemCard]}>
                {item.imageUrl ? (
                  <Image source={{ uri: item.imageUrl }} style={styles.thumb} />
                ) : (
                  <View style={styles.thumb} />
                )}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[ui.cardTitle, { textAlign: 'left' }]}>{item.serviceName}</Text>
                  <Text style={ui.helper}>
                    {AREA_LABELS[item.area]}
                    {item.area === 'HANDS' && item.length ? ` · ${lengthLabel(item.length)}` : ''}
                    {item.includeRemoval ? ' · Con retiro' : ''}
                  </Text>
                  {item.effectIds.length > 0 && (
                    <Text style={ui.helper}>{item.effectIds.map(effectName).join(', ')}</Text>
                  )}
                  <Text style={ui.helper}>{formatRange(item.durationMinMin, item.durationMaxMin)}</Text>
                  <Text style={ui.price}>{formatMoney(quoted?.price ?? item.price)}</Text>
                  {item.designPhotos.length > 0 && (
                    <DesignPhotoStrip photos={item.designPhotos} size={48} title={item.serviceName} />
                  )}
                  {item.designPhotos.length > 0 && <DesignPreferenceTag value={item.designPreference} />}
                  {!!item.designNote && (
                    <IconLabel icon="note" size={14} style={{ alignItems: 'flex-start' }} textStyle={ui.helper}>
                      {item.designNote}
                    </IconLabel>
                  )}
                  <View style={styles.actions}>
                    <Pressable
                      onPress={() =>
                        router.push({ pathname: '/(client)/service/[id]', params: { id: item.serviceId, from: 'cart' } } as never)
                      }
                    >
                      <Text style={styles.link}>Editar</Text>
                    </Pressable>
                    <Pressable onPress={() => cart.remove(item.serviceId)}>
                      <Text style={[styles.link, { color: colors.dangerDark }]}>Quitar</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        {cart.count < MAX_CART_ITEMS && (
          <Button
            title="+ Agregar otro servicio"
            variant="secondary"
            onPress={() => goToClientTab('catalog')}
            style={{ marginBottom: spacing.lg }}
          />
        )}

        <View style={[ui.card, ui.cardAccent, { marginBottom: spacing.xl }]}>
          <Text style={ui.cardTitle}>Resumen</Text>
          {quote.isLoading ? (
            <ActivityIndicator color={colors.gold} />
          ) : quote.isError ? (
            <>
              <Text style={ui.error}>
                {quote.error instanceof ApiError ? quote.error.message : 'No se pudo calcular el total.'}
              </Text>
              <Text style={ui.helper}>Si un servicio ya no está disponible, quítalo del carrito.</Text>
              <Button title="Reintentar" variant="secondary" onPress={() => void quote.refetch()} />
            </>
          ) : q ? (
            <>
              <Row label="Total de servicios" value={formatMoney(q.priceTotal)} strong accent />
              <Row label="Duración estimada" value={formatRange(q.durationMinMin, q.durationMaxMin)} strong />
              <View style={ui.divider} />
              <Row label="Anticipo para reservar" value={formatMoney(deposit)} />
              <Row label="Saldo el día de la cita" value={formatMoney(Math.max(0, q.priceTotal - deposit))} />
              <Text style={ui.helper}>
                Al reservar tendrás {window} minutos para transferir el anticipo y subir el comprobante. Si no, el
                horario se libera.
              </Text>
            </>
          ) : null}
        </View>
      </Screen>

      <View style={ui.bottomBar}>
        <View style={{ flex: 1 }}>
          <Text style={ui.strong}>{q ? formatMoney(q.priceTotal) : '—'}</Text>
          <Text style={ui.helper}>{q ? formatRange(q.durationMinMin, q.durationMaxMin) : ''}</Text>
        </View>
        <Button
          title="Elegir horario"
          onPress={() => router.push('/(client)/schedule' as never)}
          disabled={!q || quote.isFetching}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  itemCard: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  thumb: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.nude },
  actions: { flexDirection: 'row', gap: spacing.lg, marginTop: 4 },
  link: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.sm, lineHeight: typography.lineHeight.sm, color: colors.gold },
});

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { getServices } from '@/features/catalog/api';
import type { CatalogService, ServiceArea, ServiceCategory } from '@/features/catalog/types';
import { AREA_LABELS, CATEGORY_LABELS, serviceDurations } from '@/features/catalog/types';
import { MAX_CART_ITEMS, useCart } from '@/features/cart/CartContext';
import { Chip, formatRange, ui } from '@/features/cart/ui';
import { formatMoney } from '@/lib/format';
import { colors, radius, shadow, spacing, typography, centerText } from '@/theme/theme';

type AreaFilter = ServiceArea | 'ALL';
const AREAS: AreaFilter[] = ['ALL', 'HANDS', 'FEET'];
const CATEGORIES: (ServiceCategory | 'ALL')[] = ['ALL', 'ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART'];

/** "Retiro" como servicio suelto no se vende en el catálogo: se elige como opción de cada servicio. */
function isMainCatalogService(service: CatalogService): boolean {
  return service.name.trim().toLowerCase() !== 'retiro';
}

export default function CatalogScreen() {
  const cart = useCart();
  const [area, setArea] = useState<AreaFilter>('ALL');
  const [category, setCategory] = useState<ServiceCategory | 'ALL'>('ALL');

  const servicesQuery = useQuery({ queryKey: ['catalog', 'services'], queryFn: () => getServices() });
  const services = useMemo(() => (servicesQuery.data ?? []).filter(isMainCatalogService), [servicesQuery.data]);

  const filtered = useMemo(
    () =>
      services.filter(
        (s) =>
          (area === 'ALL' || (s.area ?? 'HANDS') === area) &&
          (category === 'ALL' || area === 'FEET' || s.category === category),
      ),
    [services, area, category],
  );

  const cartTotal = cart.items.reduce((sum, i) => sum + i.price, 0);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen
        refreshControl={
          <RefreshControl
            refreshing={servicesQuery.isRefetching}
            onRefresh={() => void servicesQuery.refetch()}
            tintColor={colors.gold}
          />
        }
      >
        <View style={styles.hero}>
          <Text style={[styles.eyebrow, centerText]}>Nb_nails</Text>
          <Text style={[ui.title, centerText]}>Catálogo</Text>
          <Text style={[ui.text, centerText]}>
            Elige hasta {MAX_CART_ITEMS} servicios, personalízalos y agrégalos a tu carrito. Después eliges la hora.
          </Text>
        </View>

        <View style={[ui.chipsRow, { marginBottom: spacing.sm }]}>
          {AREAS.map((a) => (
            <Chip key={a} label={a === 'ALL' ? 'Todo' : AREA_LABELS[a]} active={area === a} onPress={() => setArea(a)} />
          ))}
        </View>
        {area !== 'FEET' && (
          <View style={[ui.chipsRow, { marginBottom: spacing.lg }]}>
            {CATEGORIES.map((c) => (
              <Chip
                key={c}
                label={c === 'ALL' ? 'Todas las técnicas' : CATEGORY_LABELS[c]}
                active={category === c}
                onPress={() => setCategory(c)}
              />
            ))}
          </View>
        )}

        {servicesQuery.isLoading ? (
          <View style={ui.center}>
            <ActivityIndicator color={colors.gold} />
            <Text style={ui.helper}>Cargando catálogo…</Text>
          </View>
        ) : servicesQuery.isError ? (
          <View style={ui.card}>
            <Text style={ui.error}>No se pudo cargar el catálogo. Verifica tu conexión.</Text>
            <Button title="Reintentar" variant="secondary" onPress={() => void servicesQuery.refetch()} />
          </View>
        ) : (
          <View style={{ gap: spacing.md, marginBottom: spacing.xl }}>
            {filtered.map((s) => (
              <ServiceCard
                key={s.id}
                service={s}
                inCart={cart.has(s.id)}
                onPress={() => router.push({ pathname: '/(client)/service/[id]', params: { id: s.id } } as never)}
              />
            ))}
            {filtered.length === 0 && <Text style={[ui.helper, { textAlign: 'center' }]}>No hay servicios en esta sección.</Text>}
          </View>
        )}
      </Screen>

      {cart.count > 0 && (
        <View style={ui.bottomBar}>
          <View style={{ flex: 1 }}>
            <Text style={ui.strong}>
              {cart.count} {cart.count === 1 ? 'servicio' : 'servicios'} · {formatMoney(cartTotal)}
            </Text>
            <Text style={ui.helper}>Máximo {MAX_CART_ITEMS} por cita</Text>
          </View>
          <Button title="Ver carrito" icon="cart" onPress={() => router.push('/(client)/cart' as never)} />
        </View>
      )}
    </View>
  );
}

function ServiceCard({ service, inCart, onPress }: { service: CatalogService; inCart: boolean; onPress: () => void }) {
  const d = serviceDurations(service);
  const area = service.area ?? 'HANDS';
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, inCart && styles.cardInCart, pressed && { opacity: 0.92 }]}>
      {service.imageUrl ? (
        <Image source={{ uri: service.imageUrl }} style={styles.image} resizeMode="cover" />
      ) : (
        <View style={[styles.image, styles.imagePlaceholder]}>
          <Text style={ui.helper}>Sin foto</Text>
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <View style={ui.badge}>
            <Text style={ui.badgeText}>{AREA_LABELS[area]}</Text>
          </View>
          {inCart && (
            <View style={[ui.badge, styles.inCartBadge]}>
              <Text style={[ui.badgeText, { color: '#FFFFFF' }]}>En tu carrito</Text>
            </View>
          )}
        </View>
        <Text style={styles.name}>{service.name}</Text>
        <Text style={ui.price}>Desde {formatMoney(service.basePrice)}</Text>
        <Text style={ui.helper}>Duración: {formatRange(d.min, d.max)}</Text>
      </View>
    </Pressable>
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
    gap: 4,
    ...shadow.soft,
  },
  eyebrow: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.textMuted },
  card: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  cardInCart: { borderColor: colors.gold, backgroundColor: colors.cream },
  image: {
    width: 92,
    height: 92,
    borderRadius: radius.md,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  inCartBadge: { backgroundColor: colors.gold, borderColor: colors.gold },
  name: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
});

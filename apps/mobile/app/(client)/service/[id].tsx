import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import { getEffects, getLengths, getServices, quoteCart } from '@/features/catalog/api';
import type { NailLengthCode } from '@/features/catalog/types';
import { AREA_LABELS, CATEGORY_LABELS, serviceDurations } from '@/features/catalog/types';
import { MAX_CART_ITEMS, useCart, type CartItem } from '@/features/cart/CartContext';
import { Chip, Row, formatRange, ui } from '@/features/cart/ui';
import { ApiError } from '@/api/client';
import { formatMoney } from '@/lib/format';
import { Input } from '@/components/ui/Input';
import { DesignPhotoStrip } from '@/features/design/DesignPhotoStrip';
import { DESIGN_NOTE_MAX, MAX_DESIGN_PHOTOS, pickDesignPhotos } from '@/features/design/photos';
import { DESIGN_FIELD_LABEL, DESIGN_FIELD_PLACEHOLDER, DesignPreferenceChips } from '@/features/design/preference';
import { colors, radius, spacing } from '@/theme/theme';

export default function ServiceDetailScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  // "Ver carrito" regresa al carrito si vinimos de ahí (Editar); si no, lo abre encima, sin borrar este paso.
  const openCart = () => (from === 'cart' ? router.back() : router.push('/(client)/cart' as never));
  const cart = useCart();
  const existing = cart.get(String(id));

  const servicesQuery = useQuery({ queryKey: ['catalog', 'services'], queryFn: () => getServices() });
  const effectsQuery = useQuery({ queryKey: ['catalog', 'effects'], queryFn: getEffects });
  const lengthsQuery = useQuery({ queryKey: ['catalog', 'lengths'], queryFn: getLengths });

  const service = servicesQuery.data?.find((s) => s.id === id);
  const area = service?.area ?? 'HANDS';
  const isHands = area === 'HANDS';
  const lengths = (lengthsQuery.data ?? []).filter((l) => l.active);
  const effects = useMemo(() => (effectsQuery.data ?? []).filter((e) => e.type === 'EFFECT' && e.active), [effectsQuery.data]);

  const [pickedLength, setLength] = useState<NailLengthCode | undefined>(existing?.length);
  const [effectIds, setEffectIds] = useState<string[]>(existing?.effectIds ?? []);
  const [includeRemoval, setIncludeRemoval] = useState(existing?.includeRemoval ?? false);
  const [designPhotos, setDesignPhotos] = useState(existing?.designPhotos ?? []);
  const [designNote, setDesignNote] = useState(existing?.designNote ?? '');
  const [designPreference, setDesignPreference] = useState(existing?.designPreference ?? null);
  const [preparing, setPreparing] = useState(false);

  const addDesign = async (source: 'library' | 'camera') => {
    setPreparing(true);
    try {
      const uris = await pickDesignPhotos(source, MAX_DESIGN_PHOTOS - designPhotos.length);
      const stamp = Date.now();
      setDesignPhotos((prev) => [...prev, ...uris.map((uri, i) => ({ key: `${stamp}-${i}`, uri }))].slice(0, MAX_DESIGN_PHOTOS));
    } finally {
      setPreparing(false);
    }
  };

  // Manos: largo por defecto M (o el primero activo) mientras no elija otro.
  const length = pickedLength ?? lengths.find((l) => l.code === 'M')?.code ?? lengths[0]?.code;

  const item = { serviceId: String(id), length: isHands ? length : undefined, effectIds, includeRemoval };
  const ready = Boolean(service) && (!isHands || Boolean(length));

  const quoteQuery = useQuery({
    queryKey: ['quote-item', item],
    queryFn: () => quoteCart([item]),
    enabled: ready,
    staleTime: 60_000,
  });
  const quoted = quoteQuery.data?.items[0];

  const toggleEffect = (effectId: string) =>
    setEffectIds((prev) => (prev.includes(effectId) ? prev.filter((x) => x !== effectId) : [...prev, effectId]));

  const addToCart = () => {
    if (!service || !quoted) return;
    const entry: CartItem = {
      serviceId: service.id,
      serviceName: service.name,
      area,
      imageUrl: service.imageUrl,
      length: isHands ? length : undefined,
      effectIds,
      includeRemoval,
      price: quoted.price,
      durationMinMin: quoted.durationMinMin,
      durationMaxMin: quoted.durationMaxMin,
      designPhotos,
      designNote: designNote.trim(),
      designPreference: designPhotos.length > 0 ? designPreference : null,
    };
    const result = cart.add(entry);
    if (result === 'full') {
      Alert.alert(
        'Carrito lleno',
        `Puedes reservar hasta ${MAX_CART_ITEMS} servicios por cita. Quita uno del carrito para agregar este.`,
        [
          { text: 'Seguir viendo', style: 'cancel' },
          { text: 'Ver carrito', onPress: openCart },
        ],
      );
      return;
    }
    Alert.alert(result === 'updated' ? 'Carrito actualizado' : 'Agregado al carrito', `${service.name} · ${formatMoney(quoted.price)}`, [
      { text: 'Seguir comprando', onPress: () => router.back() },
      { text: 'Ver carrito', onPress: openCart },
    ]);
  };

  if (servicesQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <View style={ui.center}>
          <ActivityIndicator color={colors.gold} />
        </View>
      </Screen>
    );
  }

  if (!service) {
    return (
      <Screen scroll={false}>
        <Stack.Screen options={{ title: 'Servicio' }} />
        <View style={ui.card}>
          <Text style={ui.text}>Este servicio ya no está disponible.</Text>
          <Button title="Volver al catálogo" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const d = serviceDurations(service);
  const removalPrice = service.removalPrice ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: service.name }} />
      <Screen>
        {service.imageUrl ? <Image source={{ uri: service.imageUrl }} style={styles.hero} resizeMode="cover" /> : null}

        <View style={[ui.card, { marginBottom: spacing.md }]}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={ui.badge}>
              <Text style={ui.badgeText}>{AREA_LABELS[area]}</Text>
            </View>
            {isHands && (
              <View style={ui.badge}>
                <Text style={ui.badgeText}>{CATEGORY_LABELS[service.category]}</Text>
              </View>
            )}
          </View>
          <Text style={ui.title}>{service.name}</Text>
          {!!service.description && <Text style={ui.text}>{service.description}</Text>}
          <Row label="Precio base" value={formatMoney(service.basePrice)} />
          <Row label="Duración" value={formatRange(d.min, d.max)} />
          <Text style={ui.helper}>El largo, los efectos y el retiro cambian el precio, no la duración.</Text>
        </View>

        {isHands && (
          <View style={[ui.card, { marginBottom: spacing.md }]}>
            <Text style={ui.cardTitle}>Largo de uña</Text>
            <View style={ui.chipsRow}>
              {lengths.map((l) => (
                <Chip
                  key={l.code}
                  label={`${l.label}${l.priceModifier > 0 ? ` · +${formatMoney(l.priceModifier)}` : ''}`}
                  active={length === l.code}
                  onPress={() => setLength(l.code)}
                />
              ))}
            </View>
          </View>
        )}

        {effects.length > 0 && (
          <View style={[ui.card, { marginBottom: spacing.md }]}>
            <Text style={ui.cardTitle}>Efectos y adicionales</Text>
            <View style={ui.chipsRow}>
              {effects.map((e) => (
                <Chip
                  key={e.id}
                  label={`${e.name} · +${formatMoney(e.price)}`}
                  active={effectIds.includes(e.id)}
                  onPress={() => toggleEffect(e.id)}
                />
              ))}
            </View>
          </View>
        )}

        <View style={[ui.card, { marginBottom: spacing.md }]}>
          <Text style={ui.cardTitle}>¿Traes uñas puestas?</Text>
          <View style={ui.chipsRow}>
            <Chip label="Sin retiro" active={!includeRemoval} onPress={() => setIncludeRemoval(false)} />
            <Chip
              label={`Con retiro${removalPrice > 0 ? ` · +${formatMoney(removalPrice)}` : ''}`}
              active={includeRemoval}
              onPress={() => setIncludeRemoval(true)}
            />
          </View>
        </View>

        <View style={[ui.card, { marginBottom: spacing.md }]}>
          <IconLabel icon="camera" size={20} textStyle={ui.cardTitle}>
            Tu diseño (opcional)
          </IconLabel>
          <Text style={ui.helper}>
            Sube hasta {MAX_DESIGN_PHOTOS} fotos del diseño que quieres para este servicio. Tu manicurista las verá antes de tu cita.
          </Text>
          <DesignPhotoStrip
            photos={designPhotos}
            onAdd={(source) => void addDesign(source)}
            onRemove={(key) => setDesignPhotos((prev) => prev.filter((p) => p.key !== key))}
            adding={preparing}
            title={service.name}
          />
          {designPhotos.length > 0 && <DesignPreferenceChips value={designPreference} onChange={setDesignPreference} />}
          <Input
            label={DESIGN_FIELD_LABEL}
            value={designNote}
            onChangeText={setDesignNote}
            maxLength={DESIGN_NOTE_MAX}
            multiline
            placeholder={DESIGN_FIELD_PLACEHOLDER}
          />
          <Text style={[ui.helper, { textAlign: 'right' }]}>
            {designNote.length}/{DESIGN_NOTE_MAX}
          </Text>
        </View>

        <View style={[ui.card, ui.cardAccent, { marginBottom: spacing.xl }]}>
          <Text style={ui.cardTitle}>Tu selección</Text>
          {quoteQuery.isFetching && !quoted ? (
            <Text style={ui.helper}>Calculando…</Text>
          ) : quoteQuery.isError ? (
            <Text style={ui.error}>
              {quoteQuery.error instanceof ApiError ? quoteQuery.error.message : 'No se pudo calcular el precio.'}
            </Text>
          ) : quoted ? (
            <>
              <Row label="Base" value={formatMoney(quoted.breakdown.base)} />
              {isHands && <Row label="Largo" value={formatMoney(quoted.breakdown.length)} />}
              <Row label="Efectos" value={formatMoney(quoted.breakdown.effects)} />
              <Row label="Retiro" value={formatMoney(quoted.breakdown.removal)} />
              <View style={ui.divider} />
              <Row label="Total del servicio" value={formatMoney(quoted.price)} strong accent />
            </>
          ) : null}
        </View>
      </Screen>

      <View style={ui.bottomBar}>
        <View style={{ flex: 1 }}>
          <Text style={ui.strong}>{quoted ? formatMoney(quoted.price) : '—'}</Text>
          <Text style={ui.helper}>
            Carrito: {cart.count}/{MAX_CART_ITEMS}
          </Text>
        </View>
        <Button
          title={existing ? 'Actualizar carrito' : 'Agregar al carrito'}
          onPress={addToCart}
          disabled={!quoted || quoteQuery.isFetching}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    width: '100%',
    height: 200,
    borderRadius: radius.xl,
    marginBottom: spacing.md,
    backgroundColor: colors.nude,
  },
});


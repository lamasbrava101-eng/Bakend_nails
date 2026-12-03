import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { getEffects, getLengths, getServices, quote } from '@/features/catalog/api';
import type { CatalogEffect, CatalogService, NailLength, QuoteResult, ServiceCategory } from '@/features/catalog/types';
import { CATEGORY_LABELS } from '@/features/catalog/types';
import { formatDuration, formatMoney } from '@/lib/format';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const CATEGORIES: Array<ServiceCategory | 'ALL'> = ['ALL', 'ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART'];

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active ? styles.chipActive : styles.chipInactive]}
    >
      <Text style={[styles.chipText, active ? styles.chipTextActive : styles.chipTextInactive]}>{label}</Text>
    </Pressable>
  );
}

function isMainCatalogService(service: CatalogService): boolean {
  return service.name.trim().toLowerCase() !== 'retiro';
}

export default function CatalogScreen() {
  const [activeCategory, setActiveCategory] = useState<ServiceCategory | 'ALL'>('ALL');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedLength, setSelectedLength] = useState<'S' | 'M' | 'L' | 'XL'>('M');
  const [selectedEffectIds, setSelectedEffectIds] = useState<string[]>([]);
  const [includeRemoval, setIncludeRemoval] = useState(false);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);
  const [quoting, setQuoting] = useState(false);

  const servicesQuery = useQuery({ queryKey: ['catalog', 'services'], queryFn: () => getServices() });
  const effectsQuery = useQuery({ queryKey: ['catalog', 'effects'], queryFn: getEffects });
  const lengthsQuery = useQuery({ queryKey: ['catalog', 'lengths'], queryFn: getLengths });

  const services = servicesQuery.data ?? [];
  const effects = effectsQuery.data ?? [];
  const lengths = lengthsQuery.data ?? [];

  const mainServices = useMemo(() => services.filter(isMainCatalogService), [services]);

  useEffect(() => {
    if (mainServices.length === 0) return;
    if (!selectedServiceId || !mainServices.some((s) => s.id === selectedServiceId)) {
      setSelectedServiceId(mainServices[0].id);
    }
  }, [mainServices, selectedServiceId]);

  const filteredServices = useMemo(
    () => (activeCategory === 'ALL' ? mainServices : mainServices.filter((s) => s.category === activeCategory)),
    [mainServices, activeCategory],
  );

  const extraEffects = useMemo(() => effects.filter((e) => e.type === 'EFFECT' && e.active), [effects]);

  useEffect(() => {
    if (!selectedServiceId) {
      setQuoteResult(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setQuoting(true);
      try {
        const data = await quote({
          serviceId: selectedServiceId,
          length: selectedLength,
          effectIds: selectedEffectIds,
          includeRemoval,
        });
        if (!cancelled) setQuoteResult(data);
      } catch {
        if (!cancelled) setQuoteResult(null);
      } finally {
        if (!cancelled) setQuoting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedServiceId, selectedLength, selectedEffectIds, includeRemoval]);

  const toggleEffect = (id: string) => {
    setSelectedEffectIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedService = services.find((s) => s.id === selectedServiceId);

  const loading = servicesQuery.isLoading || effectsQuery.isLoading || lengthsQuery.isLoading;
  const error = servicesQuery.error || effectsQuery.error || lengthsQuery.error;

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>Nb_nails</Text>
        <Text style={styles.title}>Catálogo y cotizador</Text>
        <Text style={styles.text}>Explora servicios, duraciones y calcula tu cotización en tiempo real.</Text>
      </View>

      {loading && (
        <View style={styles.centerBox}>
          <ActivityIndicator color={colors.gold} />
          <Text style={styles.helper}>Cargando catálogo…</Text>
        </View>
      )}
      {!!error && <Text style={styles.error}>No se pudo cargar el catálogo. Verifica tu conexión.</Text>}

      {!loading && (
        <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Servicios</Text>
            <View style={styles.chipsRow}>
              {CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  label={c === 'ALL' ? 'Todos' : CATEGORY_LABELS[c]}
                  active={activeCategory === c}
                  onPress={() => setActiveCategory(c)}
                />
              ))}
            </View>
            <View style={styles.cardsWrap}>
              {filteredServices.map((s) => (
                <ServiceCard
                  key={s.id}
                  service={s}
                  selected={selectedServiceId === s.id}
                  onSelect={() => setSelectedServiceId(s.id)}
                />
              ))}
              {filteredServices.length === 0 && <Text style={styles.helper}>No hay servicios en esta categoría.</Text>}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Cotizador dinámico</Text>
            <Text style={styles.helper}>
              Servicio seleccionado: <Text style={styles.helperStrong}>{selectedService?.name ?? 'Elige un servicio del catálogo'}</Text>
            </Text>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>1) Tamaño / Largo de la uña</Text>
              <View style={styles.chipsRow}>
                {lengths.map((l) => (
                  <Chip
                    key={l.code}
                    label={`${l.label} (${l.code})`}
                    active={selectedLength === l.code}
                    onPress={() => setSelectedLength(l.code)}
                  />
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>2) Efectos / Adicionales</Text>
              <View style={styles.chipsRow}>
                {extraEffects.map((e) => (
                  <Chip
                    key={e.id}
                    label={`${e.name} (+${formatMoney(e.price)} · +${formatDuration(e.durationMin)})`}
                    active={selectedEffectIds.includes(e.id)}
                    onPress={() => toggleEffect(e.id)}
                  />
                ))}
                {extraEffects.length === 0 && <Text style={styles.helper}>No hay efectos/adicionales disponibles.</Text>}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>3) Retiro</Text>
              <View style={styles.chipsRow}>
                <Chip label="Sin retiro" active={!includeRemoval} onPress={() => setIncludeRemoval(false)} />
                <Chip
                  label={`Con retiro (+${formatDuration(selectedService?.removalDurationMin ?? 0)}${(selectedService?.removalPrice ?? 0) > 0 ? `, +${formatMoney(selectedService?.removalPrice ?? 0)}` : ''})`}
                  active={includeRemoval}
                  onPress={() => setIncludeRemoval(true)}
                />
              </View>
            </View>

            <View style={[styles.card, styles.summaryCard]}>
              <Text style={styles.cardTitle}>Resumen de cotización</Text>
              {quoting && <Text style={styles.helper}>Calculando…</Text>}
              {!quoting && quoteResult && (
                <View style={{ gap: 8 }}>
                  <SummaryRow label="Base" value={formatMoney(quoteResult.breakdown.base)} />
                  <SummaryRow label="Largo" value={formatMoney(quoteResult.breakdown.length)} />
                  <SummaryRow label="Efectos/adicionales" value={formatMoney(quoteResult.breakdown.effects)} />
                  <SummaryRow label="Retiro" value={formatMoney(quoteResult.breakdown.removal)} />
                  <View style={styles.divider} />
                  <SummaryRow label="Total" value={formatMoney(quoteResult.priceTotal)} strong accent />
                  <SummaryRow label="Duración estimada" value={formatDuration(quoteResult.durationMin)} strong />
                  <View style={{ marginTop: spacing.sm }}>
                    <Button
                      title="Agendar cita"
                      onPress={() =>
                        router.push({
                          pathname: '/(client)/booking',
                          params: {
                            serviceId: selectedServiceId,
                            serviceName: selectedService?.name ?? 'Servicio',
                            length: selectedLength,
                            effectIds: JSON.stringify(selectedEffectIds),
                            includeRemoval: includeRemoval ? '1' : '0',
                            durationMin: String(quoteResult.durationMin),
                            priceTotal: String(quoteResult.priceTotal),
                          },
                        } as never)
                      }
                      disabled={!selectedServiceId}
                    />
                  </View>
                </View>
              )}
              {!quoting && !quoteResult && <Text style={styles.helper}>Selecciona un servicio para ver la cotización.</Text>}
            </View>
          </View>
        </>
      )}
    </Screen>
  );
}

function ServiceCard({
  service,
  selected,
  onSelect,
}: {
  service: CatalogService;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Pressable onPress={onSelect} style={[styles.serviceCard, selected && styles.serviceCardSelected]}>
      <View style={styles.serviceCardTop}>
        {service.imageUrl ? (
          <Image source={{ uri: service.imageUrl }} style={styles.serviceImage} resizeMode="cover" />
        ) : (
          <View style={styles.serviceImagePlaceholder}>
            <Text style={styles.serviceImagePlaceholderText}>Foto de referencia</Text>
          </View>
        )}
        <View style={styles.serviceInfo}>
          <Text style={styles.serviceName}>{service.name}</Text>
          <Text style={styles.servicePrice}>{formatMoney(service.basePrice)}</Text>
          <Text style={styles.serviceMeta}>Tiempo estimado: {formatDuration(service.baseDurationMin)}</Text>
          <Text style={styles.serviceAction}>{selected ? 'Seleccionado para cotizar' : 'Toca para cotizar'}</Text>
        </View>
      </View>
    </Pressable>
  );
}

function SummaryRow({
  label,
  value,
  strong,
  accent,
}: {
  label: string;
  value: string;
  strong?: boolean;
  accent?: boolean;
}) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, strong && styles.summaryLabelStrong]}>{label}</Text>
      <Text style={[styles.summaryValue, strong && styles.summaryValueStrong, accent && styles.summaryValueAccent]}>{value}</Text>
    </View>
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
  text: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 6,
    lineHeight: 22,
  },
  section: {
    marginBottom: spacing.xl,
    gap: spacing.md,
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  summaryCard: {
    borderColor: colors.gold,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
    marginBottom: 4,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  chipInactive: {
    backgroundColor: colors.nude,
    borderColor: colors.borderGold,
  },
  chipText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  chipTextInactive: {
    color: colors.cacao,
  },
  cardsWrap: {
    gap: spacing.md,
  },
  serviceCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  serviceCardSelected: {
    borderColor: colors.gold,
    backgroundColor: colors.cream,
  },
  serviceCardTop: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  serviceImage: {
    width: 88,
    height: 88,
    borderRadius: radius.md,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  serviceImagePlaceholder: {
    width: 88,
    height: 88,
    borderRadius: radius.md,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  serviceImagePlaceholderText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
  },
  serviceInfo: {
    flex: 1,
    gap: 4,
  },
  serviceName: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  serviceMeta: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.text,
  },
  servicePrice: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.gold,
  },
  serviceAction: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
    color: colors.gold,
    marginTop: 2,
  },
  helperBox: {
    gap: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  summaryLabel: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
  },
  summaryLabelStrong: {
    fontFamily: typography.fontFamily.sansBold,
    color: colors.cacao,
  },
  summaryValue: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  summaryValueStrong: {
    fontFamily: typography.fontFamily.sansBold,
  },
  summaryValueAccent: {
    color: colors.gold,
    fontSize: typography.size.md,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderGoldSoft,
    marginVertical: 4,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  helperStrong: {
    fontFamily: typography.fontFamily.sansBold,
    color: colors.cacao,
  },
  centerBox: {
    alignItems: 'center',
    gap: 8,
    padding: spacing.lg,
  },
  error: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.dangerDark,
  },
});

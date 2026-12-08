import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/auth/AuthContext';
import { getStudioConfig } from '@/features/booking/api';
import { colors, radius, shadow, spacing, typography, cardStyle, centerText } from '@/theme/theme';

export default function ClientHomeScreen() {
  const { user } = useAuth();
  const name = user?.firstName || 'Clienta';

  const studioQuery = useQuery({
    queryKey: ['studio-config'],
    queryFn: getStudioConfig,
    staleTime: 60_000,
  });
  const studio = studioQuery.data;

  const brandName = studio?.brandName?.trim() || 'Nb_nails';
  const welcomeTitle = studio?.homeWelcomeTitle?.trim() || `Hola, ${name}`;
  const welcomeSubtitle =
    studio?.homeWelcomeSubtitle?.trim() ||
    'Bienvenida a tu espacio. Desde aquí podrás acceder a tu perfil, explorar el catálogo, cotizar tu servicio y dar seguimiento a tus citas.';

  const titleText = welcomeTitle.includes('{name}') ? welcomeTitle.replace('{name}', name) : welcomeTitle;

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={[styles.eyebrow, centerText]}>{brandName}</Text>
        <Text style={[styles.title, centerText]}>{titleText}</Text>
        <Text style={[styles.text, centerText]}>{welcomeSubtitle}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Tu experiencia {brandName}</Text>
        <Text style={styles.cardText}>
          Gestiona tu perfil, consulta el catálogo, realiza tu cotización y reserva tu cita desde la app.
        </Text>
        <Text style={styles.cardText}>
          • Catálogo y cotizador personalizados{'\n'}
          • Reservas con depósito y comprobante{'\n'}
          • Seguimiento de tus citas
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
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
    marginTop: 4,
  },
  text: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: spacing.sm,
    lineHeight: typography.lineHeight.sm,
  },
  card: {
    ...cardStyle,
    gap: 6,
  },
  cardMuted: {
    backgroundColor: colors.nude,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGold,
    marginBottom: spacing.md,
    gap: 6,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
    marginBottom: 2, textAlign: 'center', lineHeight: typography.lineHeight.md,
  },
  cardText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    lineHeight: typography.lineHeight.sm,
  },
});

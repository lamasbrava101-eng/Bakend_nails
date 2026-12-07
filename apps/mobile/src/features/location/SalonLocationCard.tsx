import React from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import type { SalonLocation } from '@/features/booking/types';
import { ui } from '@/features/cart/ui';
import { colors, spacing, typography } from '@/theme/theme';
import { bestDirectionsUrl } from './maps';

/** true si la ubicación revelada trae algo que mostrar (coordenadas, enlace o dirección). */
export function hasSalonLocation(loc?: SalonLocation | null): loc is SalonLocation {
  return Boolean(loc && (bestDirectionsUrl(loc) || loc.exactAddress));
}

/**
 * "Tu cita es aquí": solo se renderiza con la ubicación que la API ya reveló (misma regla de siempre).
 * "Cómo llegar" usa las coordenadas; si no hay, el enlace de Maps; si tampoco, queda la dirección en texto.
 */
export function SalonLocationCard({ loc, note }: { loc: SalonLocation; note?: string }) {
  const url = bestDirectionsUrl(loc);
  const openDirections = async () => {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('No se pudo abrir Maps', 'Intenta de nuevo o copia la dirección.');
    }
  };

  return (
    <View style={[ui.card, ui.cardAccent, styles.card]}>
      <IconLabel icon="mapPin" size={20} textStyle={styles.title}>
        Tu cita es aquí
      </IconLabel>
      {!!note && <Text style={ui.helper}>{note}</Text>}
      {!!loc.exactAddress && <Text style={ui.text}>{loc.exactAddress}</Text>}
      {!!loc.arrivalReference && <Text style={ui.helper}>Referencia: {loc.arrivalReference}</Text>}
      {url ? (
        <Button title="Cómo llegar" onPress={() => void openDirections()} style={styles.bigBtn} />
      ) : null}
      {!!loc.exactAddress && (
        <Button
          title="Copiar dirección"
          variant="secondary"
          onPress={async () => {
            const text = `${loc.exactAddress}${loc.arrivalReference ? `\nReferencia: ${loc.arrivalReference}` : ''}`;
            await Clipboard.setStringAsync(text);
            Alert.alert('Copiado', 'Dirección copiada al portapapeles.');
          }}
        />
      )}
      <Text style={ui.helper}>Solo tú ves esta ubicación. Si tu comprobante es rechazado, se ocultará.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  title: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao },
  bigBtn: { minHeight: 54 },
});

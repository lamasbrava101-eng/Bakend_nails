import React, { useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ApiError } from '@/api/client';
import { updateStudioConfig } from '@/features/booking/api';
import type { StudioConfigRecord } from '@/features/booking/types';
import { ui } from '@/features/cart/ui';
import { coordsFromMapsLink, isValidCoords, pointUrl, type Coords } from '@/features/location/maps';
import { colors, radius, spacing, typography } from '@/theme/theme';

/** Peor que esto, se sugiere reintentar (en interiores el GPS suele tardar en afinar). */
const GOOD_ACCURACY_M = 50;

export function SalonLocationEditor({ config }: { config?: StudioConfigRecord }) {
  if (!config) {
    return (
      <View style={[ui.card, styles.card]}>
        <Text style={ui.cardTitle}>Ubicación del local</Text>
        <Text style={ui.helper}>Cargando configuración…</Text>
      </View>
    );
  }
  const key = JSON.stringify([config.salonLat, config.salonLng, config.mapsUrl, config.exactAddress, config.arrivalReference]);
  return <SalonLocationForm key={key} config={config} />;
}

function SalonLocationForm({ config }: { config: StudioConfigRecord }) {
  const queryClient = useQueryClient();
  const [coords, setCoords] = useState<Coords | null>(() =>
    isValidCoords(config.salonLat, config.salonLng) ? { lat: config.salonLat as number, lng: config.salonLng as number } : null,
  );
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [mapsUrl, setMapsUrl] = useState(config.mapsUrl ?? '');
  const [exactAddress, setExactAddress] = useState(config.exactAddress ?? '');
  const [arrivalReference, setArrivalReference] = useState(config.arrivalReference ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Partial<StudioConfigRecord>) => updateStudioConfig(payload),
    onSuccess: async () => {
      setErr(null);
      setMsg('Ubicación del local guardada.');
      await queryClient.invalidateQueries({ queryKey: ['studio-config'] });
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'No se pudo guardar la ubicación.');
    },
  });

  const takeCurrentLocation = async () => {
    setMsg(null);
    setErr(null);
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setErr('Sin permiso de ubicación. Actívalo en los ajustes del teléfono o pega un enlace de Google Maps.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setAccuracy(pos.coords.accuracy ?? null);
    } catch {
      setErr('No se pudo obtener la ubicación. Revisa que el GPS esté encendido e inténtalo de nuevo.');
    } finally {
      setLocating(false);
    }
  };

  const readLink = () => {
    setMsg(null);
    setErr(null);
    const link = mapsUrl.trim();
    if (!/^https?:\/\//i.test(link)) return setErr('Pega un enlace que empiece con https://');
    const found = coordsFromMapsLink(link);
    if (found) {
      setCoords(found);
      setAccuracy(null);
      setMsg('Coordenadas leídas del enlace. Revisa el punto con "Ver en Google Maps" y guarda.');
    } else {
      setMsg('Este enlace no trae coordenadas (por ejemplo, los enlaces cortos maps.app.goo.gl). Se guardará el enlace tal cual.');
    }
  };

  const openPoint = () => {
    if (coords) void Linking.openURL(pointUrl(coords));
  };

  const clearCoords = () => {
    setCoords(null);
    setAccuracy(null);
  };

  const submit = (link: string) =>
    save.mutate({
      salonLat: coords?.lat ?? null,
      salonLng: coords?.lng ?? null,
      mapsUrl: link,
      exactAddress: exactAddress.trim(),
      arrivalReference: arrivalReference.trim(),
    });

  const onSave = () => {
    setMsg(null);
    setErr(null);
    const link = mapsUrl.trim();
    if (link && !/^https?:\/\//i.test(link)) return setErr('El enlace de Google Maps debe empezar con https://');
    if (!coords && !link && !exactAddress.trim()) {
      Alert.alert('Ubicación vacía', 'Sin coordenadas, enlace ni dirección, la clienta no verá cómo llegar. ¿Guardar igual?', [
        { text: 'Volver', style: 'cancel' },
        { text: 'Guardar', onPress: () => submit(link) },
      ]);
      return;
    }
    submit(link);
  };

  const poorAccuracy = accuracy !== null && accuracy > GOOD_ACCURACY_M;

  return (
    <View style={[ui.card, styles.card]}>
      <Text style={ui.cardTitle}>Ubicación del local</Text>
      <Text style={ui.helper}>
        Privada: la clienta solo la ve cuando su cita está confirmada o ya subió el comprobante. Con el punto guardado, verá el botón
        &quot;Cómo llegar&quot; que abre Google Maps con la ruta.
      </Text>

      <View style={styles.coordsBox}>
        <Text style={styles.label}>Punto en el mapa</Text>
        {coords ? (
          <>
            <Text style={styles.coordsText}>
              {coords.lat.toFixed(6)}, {coords.lng.toFixed(6)}
            </Text>
            {accuracy !== null && (
              <Text style={[ui.helper, poorAccuracy && styles.warn]}>
                Precisión: ±{Math.round(accuracy)} m
                {poorAccuracy ? '. Es poca: sal a un lugar abierto o junto a una ventana y vuelve a intentarlo.' : '. Buena precisión.'}
              </Text>
            )}
          </>
        ) : (
          <Text style={ui.helper}>Sin punto guardado.</Text>
        )}
        <Button
          title={locating ? 'Buscando ubicación…' : coords ? 'Volver a tomar mi ubicación actual' : 'Usar mi ubicación actual'}
          onPress={() => void takeCurrentLocation()}
          loading={locating}
        />
        <Text style={ui.helper}>Hazlo estando dentro del local.</Text>
        {coords && (
          <View style={styles.rowBtns}>
            <Button title="Ver en Google Maps" variant="secondary" onPress={openPoint} style={{ flex: 1 }} />
            <Button title="Quitar punto" variant="ghost" onPress={clearCoords} style={{ flex: 1 }} />
          </View>
        )}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Input
          label="O pega un enlace de Google Maps"
          value={mapsUrl}
          onChangeText={setMapsUrl}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="https://www.google.com/maps/..."
        />
        <Button title="Leer coordenadas del enlace" variant="secondary" onPress={readLink} />
      </View>

      <Input label="Dirección (opcional)" value={exactAddress} onChangeText={setExactAddress} multiline placeholder="Calle, número, sector" />
      <Input
        label="Referencia de llegada (opcional)"
        value={arrivalReference}
        onChangeText={setArrivalReference}
        multiline
        placeholder="Ej. casa color crema, frente al parque, segundo piso"
      />

      {!!err && <Text style={ui.error}>{err}</Text>}
      {!!msg && <Text style={styles.success}>{msg}</Text>}
      <Button title={save.isPending ? 'Guardando...' : 'Guardar ubicación del local'} onPress={onSave} loading={save.isPending} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.lg, gap: spacing.md },
  label: { fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.sm, color: colors.cacao },
  coordsBox: {
    backgroundColor: colors.cream,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    padding: spacing.md,
    gap: spacing.sm,
  },
  coordsText: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  warn: { color: '#8A4B12' },
  rowBtns: { flexDirection: 'row', gap: spacing.sm },
  success: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: '#1F6B3A' },
});

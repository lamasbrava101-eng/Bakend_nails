import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { PhotoViewer } from './PhotoViewer';
import { MAX_DESIGN_PHOTOS } from './photos';

export interface StripPhoto {
  key: string;
  /** Local (file://) o URL firmada; null si no se pudo firmar. */
  uri: string | null;
  busy?: boolean;
}

/**
 * Miniaturas del diseño (hasta 3). Al tocar una se abre el visor a pantalla completa.
 * Con `onAdd`/`onRemove` se puede editar: botones "Galería" y "Cámara" y una X por foto.
 */
export function DesignPhotoStrip({
  photos,
  onAdd,
  onRemove,
  adding,
  size = 72,
  title,
}: {
  photos: StripPhoto[];
  onAdd?: (source: 'library' | 'camera') => void;
  onRemove?: (key: string) => void;
  adding?: boolean;
  size?: number;
  title?: string;
}) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const canAdd = Boolean(onAdd) && photos.length < MAX_DESIGN_PHOTOS;

  return (
    <View style={{ gap: spacing.sm }}>
      {(photos.length > 0 || adding) && (
        <View style={styles.row}>
          {photos.map((p, i) => (
            <View key={p.key} style={{ width: size, height: size }}>
              <Pressable onPress={() => setViewerIndex(i)} style={[styles.thumb, { width: size, height: size }]}>
                {p.uri ? (
                  <Image source={{ uri: p.uri }} style={{ width: size, height: size }} resizeMode="cover" />
                ) : (
                  <Text style={styles.missing}>📷</Text>
                )}
                {p.busy && (
                  <View style={styles.busy}>
                    <ActivityIndicator color="#fff" />
                  </View>
                )}
              </Pressable>
              {onRemove && !p.busy && (
                <Pressable
                  onPress={() => onRemove(p.key)}
                  style={styles.remove}
                  hitSlop={10}
                  accessibilityLabel="Quitar foto"
                >
                  <Text style={styles.removeText}>✕</Text>
                </Pressable>
              )}
            </View>
          ))}
          {adding && (
            <View style={[styles.thumb, styles.placeholder, { width: size, height: size }]}>
              <ActivityIndicator color={colors.gold} />
            </View>
          )}
        </View>
      )}
      {canAdd && (
        <View style={styles.buttons}>
          <Button title="Galería" variant="secondary" onPress={() => onAdd?.('library')} disabled={adding} style={{ flex: 1 }} />
          <Button title="Cámara" variant="secondary" onPress={() => onAdd?.('camera')} disabled={adding} style={{ flex: 1 }} />
        </View>
      )}
      {onAdd && !canAdd && <Text style={styles.helper}>Máximo {MAX_DESIGN_PHOTOS} fotos por servicio.</Text>}
      <PhotoViewer photos={photos.map((p) => p.uri)} index={viewerIndex} onClose={() => setViewerIndex(null)} title={title} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  thumb: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: { borderStyle: 'dashed' },
  busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  remove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.cacao,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  removeText: { color: '#fff', fontSize: 12, fontFamily: typography.fontFamily.sansBold },
  missing: { fontSize: 22 },
  buttons: { flexDirection: 'row', gap: spacing.sm },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted },
});

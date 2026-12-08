import React from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconLabel } from '@/components/icons/IconLabel';
import { typography } from '@/theme/theme';

/** Visor a pantalla completa: desliza entre fotos y cierra con el botón. */
export function PhotoViewer({
  photos,
  index,
  onClose,
  title,
}: {
  photos: (string | null)[];
  index: number | null;
  onClose: () => void;
  title?: string;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = React.useState(index ?? 0);
  const visible = index !== null && photos.length > 0;

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose} onShow={() => setCurrent(index ?? 0)}>
      <View style={styles.root}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: (index ?? 0) * width, y: 0 }}
          onMomentumScrollEnd={(e) => setCurrent(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {photos.map((uri, i) => (
            <View key={`${i}-${uri ?? 'x'}`} style={{ width, height, justifyContent: 'center' }}>
              {uri ? (
                <Image source={{ uri }} style={{ width, height: height * 0.8 }} resizeMode="contain" />
              ) : (
                <Text style={styles.missing}>No se pudo cargar esta foto.</Text>
              )}
            </View>
          ))}
        </ScrollView>
        <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <Text style={styles.counter}>
            {title ? `${title} · ` : ''}
            {Math.min(current + 1, photos.length)} / {photos.length}
          </Text>
          <Pressable onPress={onClose} style={styles.close} accessibilityLabel="Cerrar visor" hitSlop={12}>
            <IconLabel icon="close" size={16} tone="plain" color="#FFFFFF" textStyle={styles.closeText}>
              Cerrar
            </IconLabel>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  counter: { flex: 1, color: '#fff', fontFamily: typography.fontFamily.sansSemiBold, fontSize: typography.size.md, lineHeight: typography.lineHeight.md },
  close: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  closeText: { color: '#fff', fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, lineHeight: typography.lineHeight.md },
  missing: { color: '#ddd', textAlign: 'center', fontFamily: typography.fontFamily.sans },
});

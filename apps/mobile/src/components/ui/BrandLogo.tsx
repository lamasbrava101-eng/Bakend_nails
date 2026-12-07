import React, { useEffect, useState } from 'react';
import { Image, Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native';
import { colors, shadow } from '@/theme/theme';

const LOGO = require('../../../assets/logo-original.png');

/**
 * Logo de Nb_nails (el letrero de mármol) para login y registro.
 * Se adapta al ancho del celular y se achica con el teclado abierto para no tapar el formulario.
 */
export function BrandLogo({ size = 'large' }: { size?: 'large' | 'medium' }) {
  const { width, height } = useWindowDimensions();
  const keyboardOpen = useKeyboardOpen();

  const max = size === 'large' ? 200 : 150;
  // Pantallas bajas (celulares pequeños): el logo ocupa menos alto.
  const base = Math.min(max, width * 0.5, height * 0.24);
  const side = Math.round(keyboardOpen ? Math.min(base, 84) : base);

  return (
    <View style={[styles.frame, { width: side, height: side, borderRadius: side * 0.16 }]}>
      <Image
        source={LOGO}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        accessibilityLabel="Nb Nails · Nayeli Bravo"
      />
    </View>
  );
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.gold,
    backgroundColor: colors.nude,
    marginBottom: 6,
    ...shadow.soft,
  },
});

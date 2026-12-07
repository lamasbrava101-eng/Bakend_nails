import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput } from 'react-native';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { Input } from '@/components/ui/Input';

type Props = Omit<React.ComponentProps<typeof Input>, 'secureTextEntry' | 'right'>;

/**
 * Campo de contraseña con "ojito" para mostrarla u ocultarla. Recibe las mismas props que Input,
 * así sigue funcionando igual dentro de un Controller de React Hook Form.
 */
export const PasswordInput = React.forwardRef<React.ElementRef<typeof TextInput>, Props>(function PasswordInput(
  props,
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      ref={ref}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      secureTextEntry={!visible}
      right={
        <Pressable
          onPress={() => setVisible((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          style={({ pressed }) => [styles.eye, pressed && { opacity: 0.6 }]}
        >
          <GoldIcon name={visible ? 'eyeOff' : 'eye'} size={22} tone={visible ? 'gold' : 'soft'} />
        </Pressable>
      }
    />
  );
});

const styles = StyleSheet.create({
  eye: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

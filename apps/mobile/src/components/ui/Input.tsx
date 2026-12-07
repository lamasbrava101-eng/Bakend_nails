import React from 'react';
import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/theme/theme';

type Props = TextInputProps & {
  label: string;
  error?: string;
  /** Elemento dentro del campo, a la derecha (p. ej. el ojito de PasswordInput). */
  right?: React.ReactNode;
};

export const Input = React.forwardRef<React.ElementRef<typeof TextInput>, Props>(function Input(
  { label, error, style, right, ...props },
  ref,
) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          ref={ref}
          placeholderTextColor={colors.textSoft}
          style={[styles.input, error && styles.inputError, !!right && styles.inputWithRight, style]}
          {...props}
        />
        {!!right && <View style={styles.right}>{right}</View>}
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  label: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.pearl,
    color: colors.text,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  inputWithRight: {
    paddingRight: 52,
  },
  right: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    justifyContent: 'center',
  },
  inputError: {
    borderColor: colors.dangerDark,
  },
  error: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.dangerDark,
  },
});

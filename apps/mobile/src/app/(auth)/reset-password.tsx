import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { resetPasswordApi } from '@/features/auth/api';
import { ApiError } from '@/api/client';
import { colors, radius, shadow, spacing, typography, centerText } from '@/theme/theme';

const schema = z
  .object({
    email: z.string().min(1, 'Ingresa tu correo').email('Correo inválido'),
    token: z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos'),
    password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
    confirmPassword: z.string().min(8, 'Confirma tu nueva contraseña'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Las contraseñas no coinciden',
    path: ['confirmPassword'],
  });

type FormValues = z.infer<typeof schema>;

export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ token?: string; email?: string }>();
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', token: '', password: '', confirmPassword: '' },
  });

  useEffect(() => {
    if (typeof params.token === 'string' && params.token) {
      setValue('token', params.token);
    }
    if (typeof params.email === 'string' && params.email) {
      setValue('email', params.email);
    }
  }, [params.token, params.email, setValue]);

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    setSuccessMessage(null);
    try {
      const res = await resetPasswordApi(values.email.trim(), values.token.trim(), values.password);
      setSuccessMessage(res.message);
      setTimeout(() => {
        router.dismissTo('/(auth)/login');
      }, 1200);
    } catch (e) {
      if (e instanceof ApiError) {
        setServerError(e.message || 'No se pudo restablecer la contraseña');
      } else {
        setServerError('Error de red. Verifica tu conexión e inténtalo de nuevo.');
      }
    }
  };

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={[styles.title, centerText]}>Nueva contraseña</Text>
          <Text style={[styles.subtitle, centerText]}>
            Escribe el código de 6 dígitos que llegó a tu correo y elige tu nueva contraseña.
          </Text>
        </View>

        <View style={styles.form}>
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label="Correo"
                autoCapitalize="none"
                keyboardType="email-address"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.email?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="token"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label="Código de 6 dígitos"
                keyboardType="number-pad"
                maxLength={6}
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.token?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <PasswordInput
                label="Nueva contraseña"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.password?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <PasswordInput
                label="Confirmar nueva contraseña"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.confirmPassword?.message}
              />
            )}
          />

          {!!serverError && <Text style={styles.error}>{serverError}</Text>}
          {!!successMessage && <Text style={styles.success}>{successMessage}</Text>}

          <Button
            title={isSubmitting ? 'Guardando...' : 'Actualizar contraseña'}
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
          />
          <Button title="Volver al inicio de sesión" variant="ghost" onPress={() => router.dismissTo('/(auth)/login')} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.lg,
    ...shadow.soft,
  },
  header: {
    gap: 6,
  },
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xl,
    color: colors.cacao,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: typography.lineHeight.sm,
  },
  form: {
    gap: spacing.md,
  },
  error: {
    color: colors.dangerDark,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  success: {
    color: colors.success,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
});

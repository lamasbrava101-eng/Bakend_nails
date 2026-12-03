import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link, router, type Href } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { loginApi, registerApi } from '@/features/auth/api';
import { useAuth } from '@/auth/AuthContext';
import { ApiError } from '@/api/client';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const schema = z.object({
  firstName: z.string().optional(),
  email: z.string().min(1, 'Ingresa tu correo').email('Correo inválido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
});

type FormValues = z.infer<typeof schema>;

export default function RegisterScreen() {
  const { signIn } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', email: '', password: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      await registerApi({
        email: values.email.trim(),
        password: values.password,
        firstName: values.firstName?.trim() || undefined,
      });
      // Auto-login después del registro
      const session = await loginApi(values.email.trim(), values.password);
      await signIn(session);
      router.replace('/(client)/(tabs)' as Href);
    } catch (e) {
      if (e instanceof ApiError) {
        setServerError(e.message || 'No se pudo crear la cuenta');
      } else {
        setServerError('Error de red. Verifica tu conexión e inténtalo de nuevo.');
      }
    }
  };

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.brand}>Nb_nails</Text>
          <Text style={styles.subtitle}>Crear cuenta</Text>
          <Text style={styles.helper}>Regístrate como clienta para cotizar y reservar tu cita.</Text>
        </View>

        <View style={styles.form}>
          <Controller
            control={control}
            name="firstName"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label="Nombre (opcional)"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.firstName?.message}
              />
            )}
          />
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
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                label="Contraseña"
                secureTextEntry
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.password?.message}
              />
            )}
          />

          {!!serverError && <Text style={styles.error}>{serverError}</Text>}

          <Button
            title={isSubmitting ? 'Creando cuenta...' : 'Registrarse'}
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
          />
        </View>

        <Text style={styles.footerText}>
          ¿Ya tienes cuenta?{' '}
          <Link href="/(auth)/login" style={styles.link}>
            Inicia sesión
          </Link>
        </Text>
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
    alignItems: 'center',
    gap: 4,
  },
  brand: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  form: {
    gap: spacing.md,
  },
  error: {
    color: colors.dangerDark,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  footerText: {
    textAlign: 'center',
    color: colors.text,
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
  },
  link: {
    color: colors.cacao,
    fontFamily: typography.fontFamily.sansSemiBold,
    textDecorationLine: 'underline',
  },
});

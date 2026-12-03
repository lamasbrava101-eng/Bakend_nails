import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link, router, type Href } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { loginApi } from '@/features/auth/api';
import { useAuth } from '@/auth/AuthContext';
import { ApiError } from '@/api/client';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const schema = z.object({
  email: z.string().min(1, 'Ingresa tu correo').email('Correo inválido'),
  password: z.string().min(1, 'Ingresa tu contraseña'),
});

type FormValues = z.infer<typeof schema>;

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      const session = await loginApi(values.email.trim(), values.password);
      await signIn(session);
      if (session.user.role === 'MANICURIST' || session.user.role === 'ADMIN') {
        router.replace('/(manicurist)/(tabs)' as Href);
      } else if (session.user.role === 'CLIENT') {
        router.replace('/(client)/(tabs)' as Href);
      } else {
        setServerError('No se pudo determinar el acceso para este usuario.');
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setServerError(e.message || 'Credenciales inválidas');
      } else {
        setServerError('Error de red. Verifica tu conexión e inténtalo de nuevo.');
      }
    }
  };

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.header}>
          <View style={styles.logoMark}>
            <Text style={styles.logoMarkText}>Nb</Text>
          </View>
          <Text style={styles.brand}>Nb_nails</Text>
          <Text style={styles.subtitle}>Iniciar sesión</Text>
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

          <Button title={isSubmitting ? 'Ingresando...' : 'Ingresar'} onPress={handleSubmit(onSubmit)} loading={isSubmitting} />
        </View>

        <Text style={styles.footerText}>
          ¿Olvidaste tu contraseña?{' '}
          <Link href="/(auth)/forgot-password" style={styles.link}>
            Recuperarla
          </Link>
        </Text>

        <Text style={styles.footerText}>
          ¿No tienes cuenta?{' '}
          <Link href="/(auth)/register" style={styles.link}>
            Regístrate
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
  logoMark: {
    width: 88,
    height: 88,
    borderRadius: radius.xl,
    marginBottom: 4,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMarkText: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: 32,
    color: colors.cacao,
  },
  brand: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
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

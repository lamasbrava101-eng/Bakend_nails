import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { forgotPasswordApi } from '@/features/auth/api';
import { ApiError } from '@/api/client';
import { colors, radius, shadow, spacing, typography, centerText } from '@/theme/theme';

const schema = z.object({
  email: z.string().min(1, 'Ingresa tu correo').email('Correo inválido'),
});

type FormValues = z.infer<typeof schema>;

export default function ForgotPasswordScreen() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState('');

  const {
    control,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    setResultMessage(null);
    setDevToken(null);
    try {
      const res = await forgotPasswordApi(values.email.trim());
      setResultMessage(`${res.message} Revisa también la carpeta de spam. El código vence en 15 minutos.`);
      setSentTo(values.email.trim());
      if (res.resetToken) setDevToken(res.resetToken);
    } catch (e) {
      if (e instanceof ApiError) {
        setServerError(e.message || 'No se pudo procesar la solicitud');
      } else {
        setServerError('Error de red. Verifica tu conexión e inténtalo de nuevo.');
      }
    }
  };

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={[styles.title, centerText]}>Recuperar contraseña</Text>
          <Text style={[styles.subtitle, centerText]}>
            Ingresa tu correo y te enviaremos un código de 6 dígitos para crear una nueva contraseña.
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

          {!!serverError && <Text style={styles.error}>{serverError}</Text>}
          {!!resultMessage && <Text style={styles.success}>{resultMessage}</Text>}

          {devToken ? (
            <View style={styles.tokenBox}>
              <Text style={styles.tokenLabel}>Código de recuperación (modo desarrollo):</Text>
              <Text selectable style={styles.tokenValue}>{devToken}</Text>
              <Text style={styles.tokenHint}>Cópialo y úsalo en la pantalla de nueva contraseña.</Text>
            </View>
          ) : null}

          <Button
            title={isSubmitting ? 'Enviando...' : 'Enviar código'}
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
          />

          <Button
            title="Ya tengo el código"
            variant={resultMessage ? 'primary' : 'secondary'}
            onPress={() => {
              const email = sentTo || getValues('email').trim();
              const qs = new URLSearchParams();
              if (email) qs.set('email', email);
              if (devToken) qs.set('token', devToken);
              const suffix = qs.toString() ? `?${qs.toString()}` : '';
              router.push(`/(auth)/reset-password${suffix}` as Href);
            }}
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
  tokenBox: {
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    gap: 4,
  },
  tokenLabel: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.xs,
    color: colors.cacao,
  },
  tokenValue: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  tokenHint: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
  },
});

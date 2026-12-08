import React, { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { GoldIcon } from '@/components/icons/GoldIcon';
import { ApiError } from '@/api/client';
import { env } from '@/config/env';
import { colors, radius, spacing, typography } from '@/theme/theme';
import { STAFF_KEY, createStaff, getStaff, type StaffMember } from './api';

const schema = z.object({
  firstName: z.string().trim().min(1, 'Escribe el nombre').max(60, 'Máximo 60 caracteres'),
  lastName: z.string().trim().max(60, 'Máximo 60 caracteres'),
  email: z.string().trim().min(1, 'Escribe el correo').email('Correo inválido'),
  phone: z
    .string()
    .trim()
    .min(7, 'Escribe un teléfono válido')
    .max(20, 'Escribe un teléfono válido')
    .regex(/^\+?[\d\s()-]+$/, 'Escribe un teléfono válido'),
  password: z.string().min(8, 'Mínimo 8 caracteres').max(72, 'Máximo 72 caracteres'),
});
type FormValues = z.infer<typeof schema>;

function fullName(s: StaffMember): string {
  return [s.firstName, s.lastName].filter(Boolean).join(' ') || 'Sin nombre';
}

function createdLabel(iso: string): string {
  return DateTime.fromISO(iso).setZone(env.studioTimeZone).setLocale('es').toFormat("d 'de' LLLL yyyy");
}

/** Gestión → Equipo: manicuristas con cuenta y botón para crear una nueva. */
export function TeamSection() {
  const [creating, setCreating] = useState(false);
  const query = useQuery({ queryKey: STAFF_KEY, queryFn: getStaff });
  const staff = query.data ?? [];

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Manicuristas</Text>
        <Text style={styles.helper}>Las cuentas que pueden entrar a la Agenda y a Clientas. Las más nuevas aparecen primero.</Text>
        <Button title="+ Nueva manicurista" onPress={() => setCreating(true)} style={{ marginTop: spacing.sm }} />
      </View>

      {query.isLoading ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: spacing.lg }} />
      ) : query.isError ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>No se pudo cargar el equipo</Text>
          <Text style={styles.helper}>{query.error instanceof ApiError ? query.error.message : 'Revisa tu conexión e inténtalo de nuevo.'}</Text>
          <Button title="Reintentar" variant="secondary" onPress={() => void query.refetch()} style={{ marginTop: spacing.sm }} />
        </View>
      ) : staff.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.empty}>Todavía no hay manicuristas registradas</Text>
        </View>
      ) : (
        <View style={{ gap: spacing.md }}>
          {staff.map((s) => (
            <View key={s.id} style={styles.member}>
              <View style={styles.avatar}>
                <GoldIcon name="user" size={22} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.name}>{fullName(s)}</Text>
                <Text style={styles.meta} selectable>{s.email}</Text>
                <Text style={styles.meta} selectable>{s.phone || 'Sin teléfono'}</Text>
                <Text style={styles.metaSmall}>Cuenta creada el {createdLabel(s.createdAt)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {creating ? <NewManicuristModal onClose={() => setCreating(false)} /> : null}
    </>
  );
}

/** Formulario "+ Nueva manicurista". Se monta al abrirse, así siempre empieza vacío. */
function NewManicuristModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { control, handleSubmit, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', lastName: '', email: '', phone: '', password: '' },
  });

  const mutation = useMutation({
    mutationFn: (v: FormValues) =>
      createStaff({
        firstName: v.firstName.trim(),
        ...(v.lastName.trim() ? { lastName: v.lastName.trim() } : {}),
        email: v.email.trim(),
        phone: v.phone.trim(),
        password: v.password,
      }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: STAFF_KEY });
      onClose();
      // Solo el correo: la contraseña no se vuelve a mostrar
      Alert.alert(
        'Cuenta creada',
        `Pásale este correo a ${created.firstName ?? 'la manicurista'}:\n\n${created.email}\n\nEntra con ese correo y la contraseña temporal que escribiste. Luego puede cambiarla con "¿Olvidaste tu contraseña?".`,
      );
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        setError('email', { message: 'Este correo ya está registrado' });
        setServerError(null);
        return;
      }
      setServerError(e instanceof ApiError ? e.message : 'No se pudo crear la cuenta. Inténtalo de nuevo.');
    },
  });

  const busy = mutation.isPending;

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={{ gap: spacing.md }} keyboardShouldPersistTaps="handled">
            <Text style={styles.sheetTitle}>Nueva manicurista</Text>
            <Text style={styles.helper}>Crea su cuenta. Podrá ver la Agenda y Clientas, pero no Gestión ni Finanzas.</Text>
            <Controller
              control={control}
              name="firstName"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input label="Nombre *" value={value} onBlur={onBlur} onChangeText={onChange} error={formState.errors.firstName?.message} />
              )}
            />
            <Controller
              control={control}
              name="lastName"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input label="Apellido (opcional)" value={value} onBlur={onBlur} onChangeText={onChange} error={formState.errors.lastName?.message} />
              )}
            />
            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Correo *"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.email?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="phone"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Teléfono *"
                  keyboardType="phone-pad"
                  placeholder="+5939XXXXXXXX"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.phone?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, onBlur, value } }) => (
                <PasswordInput
                  label="Contraseña temporal *"
                  placeholder="Mínimo 8 caracteres"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={formState.errors.password?.message}
                />
              )}
            />
            <Text style={styles.helper}>Ella podrá cambiarla después con «¿Olvidaste tu contraseña?».</Text>

            {!!serverError && <Text style={styles.error}>{serverError}</Text>}

            <View style={styles.actions}>
              <Button title="Cancelar" variant="ghost" onPress={onClose} disabled={busy} style={{ flex: 1 }} />
              <Button
                title={busy ? 'Creando…' : 'Crear cuenta'}
                onPress={handleSubmit((v) => mutation.mutate(v))}
                loading={busy}
                disabled={busy}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  helper: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: 20 },
  empty: { fontFamily: typography.fontFamily.sansMedium, fontSize: typography.size.sm, color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.md },
  error: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.dangerDark },
  member: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    padding: spacing.lg,
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontFamily: typography.fontFamily.sansBold, fontSize: typography.size.md, color: colors.cacao },
  meta: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.sm, color: colors.text },
  metaSmall: { fontFamily: typography.fontFamily.sans, fontSize: typography.size.xs, color: colors.textMuted, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  sheetTitle: { fontFamily: typography.fontFamily.serifBold, fontSize: typography.size.xl, color: colors.cacao },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});

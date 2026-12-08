import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/AuthContext';
import { getMe, getTechSheet, updateMe, updateTechSheet } from '@/features/profile/api';
import { getStudioConfig } from '@/features/booking/api';
import { ApiError } from '@/api/client';
import { colors, radius, shadow, spacing, typography, cardStyle, centerText } from '@/theme/theme';
import { router } from 'expo-router';

const profileSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
});

const techSchema = z.object({
  allergies: z.string().optional(),
});

type ProfileForm = z.infer<typeof profileSchema>;
type TechForm = z.infer<typeof techSchema>;

export default function ProfileScreen() {
  const { user, signOut, updateUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [techMsg, setTechMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [techErr, setTechErr] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: getMe,
    enabled: !!userId,
  });

  const techQuery = useQuery({
    queryKey: ['tech-sheet', userId],
    queryFn: () => getTechSheet(userId!),
    enabled: !!userId,
  });

  const studioQuery = useQuery({
    queryKey: ['studio-config'],
    queryFn: getStudioConfig,
    staleTime: 60_000,
  });

  const studio = studioQuery.data;
  const brandName = studio?.brandName?.trim() || 'Nb_nails';
  const profileDescription =
    studio?.profileDescription?.trim() || 'Gestiona tu información personal y cuida tu bienestar en cada cita.';
  const healthNotice =
    studio?.healthNotice?.trim() ||
    'Por tu seguridad y bienestar, indícanos si presentas alergias (por ejemplo: a productos, monómero, acetona, látex, etc.).';

  const {
    control: profileControl,
    handleSubmit: handleProfileSubmit,
    reset: resetProfile,
    formState: { errors: profileErrors },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: { firstName: '', lastName: '', phone: '' },
  });

  const {
    control: techControl,
    handleSubmit: handleTechSubmit,
    reset: resetTech,
  } = useForm<TechForm>({
    resolver: zodResolver(techSchema),
    defaultValues: { allergies: '' },
  });

  useEffect(() => {
    if (meQuery.data) {
      resetProfile({
        firstName: meQuery.data.firstName ?? '',
        lastName: meQuery.data.lastName ?? '',
        phone: meQuery.data.phone ?? '',
      });
    }
  }, [meQuery.data, resetProfile]);

  useEffect(() => {
    if (techQuery.data) {
      resetTech({
        allergies: techQuery.data.allergies ?? '',
      });
    }
  }, [techQuery.data, resetTech]);

  const profileMutation = useMutation({
    mutationFn: updateMe,
    onSuccess: async (updated) => {
      setProfileErr(null);
      setProfileMsg('Perfil actualizado correctamente.');
      await updateUser(updated);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (e) => {
      setProfileMsg(null);
      setProfileErr(e instanceof ApiError ? e.message : 'No se pudo actualizar el perfil.');
    },
  });

  const techMutation = useMutation({
    mutationFn: (payload: Parameters<typeof updateTechSheet>[1]) => updateTechSheet(userId!, payload),
    onSuccess: async () => {
      setTechErr(null);
      setTechMsg('Alergias actualizadas correctamente.');
      await queryClient.invalidateQueries({ queryKey: ['tech-sheet', userId] });
    },
    onError: (e) => {
      setTechMsg(null);
      setTechErr(e instanceof ApiError ? e.message : 'No se pudo actualizar la información de alergias.');
    },
  });

  const onSaveProfile = (values: ProfileForm) => {
    setProfileMsg(null);
    setProfileErr(null);
    profileMutation.mutate({
      firstName: values.firstName?.trim() || undefined,
      lastName: values.lastName?.trim() || undefined,
      phone: values.phone?.trim() || undefined,
    });
  };

  const onSaveTech = (values: TechForm) => {
    setTechMsg(null);
    setTechErr(null);
    techMutation.mutate({
      allergies: values.allergies?.trim() || null,
    });
  };

  const onLogout = () => {
    Alert.alert('Cerrar sesión', '¿Deseas salir de tu cuenta?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  return (
    <Screen>
      <View style={styles.headerCard}>
        <Text style={[styles.eyebrow, centerText]}>{brandName}</Text>
        <Text style={[styles.title, centerText]}>Mi perfil</Text>
        <Text style={[styles.subtitle, centerText]}>{user?.email}</Text>
        <Text style={[styles.role, centerText]}>Rol: {user?.role === 'CLIENT' ? 'Clienta' : user?.role}</Text>
        <Text style={[styles.description, centerText]}>{profileDescription}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Datos personales</Text>
        <View style={styles.form}>
          <Controller
            control={profileControl}
            name="firstName"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Nombre" value={value} onBlur={onBlur} onChangeText={onChange} error={profileErrors.firstName?.message} />
            )}
          />
          <Controller
            control={profileControl}
            name="lastName"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Apellido" value={value} onBlur={onBlur} onChangeText={onChange} error={profileErrors.lastName?.message} />
            )}
          />
          <Controller
            control={profileControl}
            name="phone"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Teléfono" keyboardType="phone-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={profileErrors.phone?.message} />
            )}
          />
          <Input label="Correo" value={user?.email ?? ''} editable={false} />
          {!!profileErr && <Text style={styles.error}>{profileErr}</Text>}
          {!!profileMsg && <Text style={styles.success}>{profileMsg}</Text>}
          <Button
            title={profileMutation.isPending ? 'Guardando...' : 'Guardar datos personales'}
            onPress={handleProfileSubmit(onSaveProfile)}
            loading={profileMutation.isPending}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Salud y alergias</Text>
        <View style={styles.noticeBox}>
          <Text style={styles.noticeTitle}>Aviso importante de salud</Text>
          <Text style={styles.helper}>{healthNotice}</Text>
        </View>
        {techQuery.isLoading ? (
          <Text style={styles.helper}>Cargando información de alergias…</Text>
        ) : (
          <View style={styles.form}>
            <Controller
              control={techControl}
              name="allergies"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Alergias"
                  placeholder="Ej. alergia a monómero, acetona, látex, productos específicos…"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  multiline
                />
              )}
            />
            {!!techErr && <Text style={styles.error}>{techErr}</Text>}
            {!!techMsg && <Text style={styles.success}>{techMsg}</Text>}
            <Button
              title={techMutation.isPending ? 'Guardando...' : 'Guardar alergias'}
              onPress={handleTechSubmit(onSaveTech)}
              loading={techMutation.isPending}
            />
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <Button title="Cerrar sesión" variant="secondary" onPress={onLogout} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    ...shadow.soft,
  },
  eyebrow: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.textMuted,
  },
  title: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.xxl,
    color: colors.cacao,
    marginTop: 2,
  },
  subtitle: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    marginTop: 4,
  },
  role: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.gold,
    marginTop: 4,
  },
  description: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: spacing.sm,
    lineHeight: typography.lineHeight.sm,
  },
  card: {
    ...cardStyle,
  },
  cardMuted: {
    backgroundColor: colors.nude,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGold,
    marginBottom: spacing.lg,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
    marginBottom: 4, textAlign: 'center', lineHeight: typography.lineHeight.md,
  },
  helper: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: typography.lineHeight.sm,
  },
  form: {
    gap: spacing.md,
    marginTop: spacing.sm,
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
  actions: {
    marginBottom: spacing.xxl,
  },
  noticeBox: {
    backgroundColor: colors.nude,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    marginTop: 4,
    gap: 4,
  },
  noticeTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
});

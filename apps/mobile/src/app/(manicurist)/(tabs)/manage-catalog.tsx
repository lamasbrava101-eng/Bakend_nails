import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import * as ImagePicker from 'expo-image-picker';
import { DateTime } from 'luxon';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { createEffect, createService, getServices, updateService } from '@/features/catalog/api';
import { AREA_LABELS, CATEGORY_LABELS, serviceDurations } from '@/features/catalog/types';
import type { CatalogService, EffectType, ServiceArea, ServiceCategory } from '@/features/catalog/types';
import { formatRange } from '@/features/cart/ui';
import { OpeningHoursEditor } from '@/features/manage/OpeningHoursEditor';
import { SalonLocationEditor } from '@/features/manage/SalonLocationEditor';
import { getStudioConfig, updateStudioConfig } from '@/features/booking/api';
import type { BankAccountRecord, BlockedSlotRecord, StudioConfigRecord, StudioShiftRecord } from '@/features/booking/types';
import { useAuth } from '@/auth/AuthContext';
import { CatalogExtrasEditor } from '@/features/catalog/CatalogExtrasEditor';
import { DurationInput } from '@/features/manage/DurationInput';
import { ApiError } from '@/api/client';
import { formatMoney } from '@/lib/format';
import { env } from '@/config/env';
import { colors, radius, shadow, spacing, typography } from '@/theme/theme';

const CATEGORIES: ServiceCategory[] = ['ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART'];
const AREAS: ServiceArea[] = ['HANDS', 'FEET'];

const isPositiveInt = (v: string) => Number.isInteger(parseNumber(v)) && parseNumber(v) > 0;

/** Duración mínima y máxima de un servicio: enteros > 0 y mínimo ≤ máximo. Devuelve el error o null. */
function durationRangeError(minText: string, maxText: string): string | null {
  if (!isPositiveInt(minText) || !isPositiveInt(maxText)) return 'Las duraciones deben ser mayores que 0 (revisa horas y minutos).';
  if (parseNumber(minText) > parseNumber(maxText)) return 'La duración mínima no puede ser mayor que la máxima.';
  return null;
}

/** Menos que esto es casi seguro un error de tipeo (por ejemplo "3" pensando en horas): se pide confirmar. */
const SHORT_DURATION_MIN = 15;

/**
 * Si alguna duración es menor de 15 min, pregunta "¿Seguro? Son solo X minutos" antes de guardar.
 * Sin duraciones cortas, guarda de inmediato.
 */
function confirmShortDurations(minutes: number[], save: () => void) {
  const shortest = Math.min(...minutes);
  if (shortest >= SHORT_DURATION_MIN) return save();
  Alert.alert(
    '¿Seguro?',
    `Son solo ${shortest} ${shortest === 1 ? 'minuto' : 'minutos'}. Revisa las horas y los minutos del servicio.`,
    [
      { text: 'Corregir', style: 'cancel' },
      { text: 'Sí, guardar', onPress: save },
    ],
  );
}

const EFFECT_TYPES: { value: EffectType; label: string }[] = [
  { value: 'EFFECT', label: 'Efecto / adicional' },
  { value: 'REMOVAL', label: 'Retiro' },
];

function parseNumber(v: string): number {
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

async function pickImageDataUrl(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Permiso requerido', 'Necesitamos acceso a tus imágenes para seleccionar la foto de referencia.');
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 0.7,
    base64: true,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  if (asset.base64) {
    const mime = asset.mimeType || 'image/jpeg';
    return `data:${mime};base64,${asset.base64}`;
  }
  return asset.uri ?? null;
}

const serviceSchema = z.object({
  name: z.string().min(1, 'Ingresa el nombre del servicio'),
  category: z.enum(['ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART']),
  description: z.string().optional(),
  basePrice: z.string().min(1, 'Ingresa el precio').refine((v) => parseNumber(v) >= 0, 'Precio inválido'),
  area: z.enum(['HANDS', 'FEET']),
  durationMinMin: z.string().min(1, 'Ingresa la duración mínima').refine(isPositiveInt, 'Debe ser mayor que 0'),
  durationMaxMin: z.string().min(1, 'Ingresa la duración máxima').refine(isPositiveInt, 'Debe ser mayor que 0'),
  removalPrice: z.string().optional().refine((v) => !v || parseNumber(v) >= 0, 'Precio de retiro inválido'),
  removalDurationMin: z.string().optional().refine((v) => !v || (Number.isInteger(parseNumber(v)) && parseNumber(v) >= 0), 'Duración de retiro inválida'),
}).refine((v) => !isPositiveInt(v.durationMinMin) || !isPositiveInt(v.durationMaxMin) || parseNumber(v.durationMinMin) <= parseNumber(v.durationMaxMin), {
  message: 'La mínima no puede ser mayor que la máxima',
  path: ['durationMinMin'],
});

const effectSchema = z.object({
  name: z.string().min(1, 'Ingresa el nombre'),
  type: z.enum(['EFFECT', 'REMOVAL']),
  price: z.string().min(1, 'Ingresa el precio extra').refine((v) => parseNumber(v) >= 0, 'Precio inválido'),
});

type ServiceForm = z.infer<typeof serviceSchema>;
type EffectForm = z.infer<typeof effectSchema>;

interface EditableAccount extends BankAccountRecord {
  _localId: string;
}

interface EditableShift extends StudioShiftRecord {
  _localId: string;
}

function newLocalId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function SelectChips<T extends string>({
  value,
  options,
  onChange,
  getLabel,
}: {
  value: T;
  options: T[];
  onChange: (v: T) => void;
  getLabel: (v: T) => string;
}) {
  return (
    <View style={styles.chipsRow}>
      {options.map((opt) => {
        const active = opt === value;
        return (
          <Pressable key={opt} onPress={() => onChange(opt)} style={[styles.chip, active ? styles.chipActive : styles.chipInactive]}>
            <Text style={[styles.chipText, active ? styles.chipTextActive : styles.chipTextInactive]}>{getLabel(opt)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ServiceEditor({ service, onSaved }: { service: CatalogService; onSaved: () => Promise<void> | void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(service.name);
  const [basePrice, setBasePrice] = useState(String(service.basePrice));
  const [area, setArea] = useState<ServiceArea>(service.area ?? 'HANDS');
  const [durMin, setDurMin] = useState(String(serviceDurations(service).min));
  const [durMax, setDurMax] = useState(String(serviceDurations(service).max));
  const [imageUrl, setImageUrl] = useState<string | null>(service.imageUrl ?? null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const toggleActiveMutation = useMutation({
    mutationFn: () => updateService(service.id, { active: !service.active }),
    onSuccess: async () => {
      setErr(null);
      setMsg(service.active ? 'Servicio desactivado: ya no aparece en el catálogo.' : 'Servicio activado: vuelve a aparecer en el catálogo.');
      await onSaved();
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'No se pudo cambiar el estado del servicio.');
    },
  });

  useEffect(() => {
    if (!editing) {
      setName(service.name);
      setBasePrice(String(service.basePrice));
      setArea(service.area ?? 'HANDS');
      setDurMin(String(serviceDurations(service).min));
      setDurMax(String(serviceDurations(service).max));
      setImageUrl(service.imageUrl ?? null);
      setMsg(null);
      setErr(null);
    }
  }, [service, editing]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateService(service.id, {
        name: name.trim(),
        basePrice: parseNumber(basePrice),
        area,
        durationMinMin: parseNumber(durMin),
        durationMaxMin: parseNumber(durMax),
        imageUrl,
      }),
    onSuccess: async () => {
      setErr(null);
      setMsg('Servicio actualizado correctamente.');
      await onSaved();
      setEditing(false);
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : 'No se pudo actualizar el servicio.');
    },
  });

  const onPick = async () => {
    const img = await pickImageDataUrl();
    if (img) setImageUrl(img);
  };

  const onSave = () => {
    setMsg(null);
    setErr(null);
    if (!name.trim()) return setErr('Ingresa el nombre del servicio.');
    const price = parseNumber(basePrice);
    if (!Number.isFinite(price) || price < 0) return setErr('Ingresa un precio válido.');
    const rangeErr = durationRangeError(durMin, durMax);
    if (rangeErr) return setErr(rangeErr);
    confirmShortDurations([parseNumber(durMin), parseNumber(durMax)], () => saveMutation.mutate());
  };

  return (
    <View style={styles.existingItem}>
      <View style={styles.existingTop}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.existingThumb} />
        ) : (
          <View style={[styles.existingThumb, styles.existingThumbPlaceholder]}>
            <Text style={styles.thumbPlaceholderText}>Sin foto</Text>
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.existingName}>{service.name}</Text>
          <Text style={styles.existingMeta}>
            {formatMoney(service.basePrice)} · {formatRange(serviceDurations(service).min, serviceDurations(service).max)}
          </Text>
          <Text style={styles.existingMetaSmall}>
            {AREA_LABELS[service.area ?? 'HANDS']} · {CATEGORY_LABELS[service.category]}{service.active ? '' : ' · Inactivo'}
          </Text>
        </View>
      </View>

      {!editing ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Editar servicio" variant="secondary" onPress={() => setEditing(true)} style={{ flex: 1 }} />
          <Button
            title={service.active ? 'Desactivar' : 'Activar'}
            variant={service.active ? 'ghost' : 'primary'}
            onPress={() => toggleActiveMutation.mutate()}
            loading={toggleActiveMutation.isPending}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
      {!editing && !!err && <Text style={styles.error}>{err}</Text>}
      {editing ? (
        <View style={styles.form}>
          <Input label="Nombre del servicio" value={name} onChangeText={setName} />
          <Input label="Precio ($)" value={basePrice} onChangeText={setBasePrice} keyboardType="decimal-pad" />
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Zona</Text>
            <SelectChips<ServiceArea> value={area} options={AREAS} onChange={setArea} getLabel={(a) => AREA_LABELS[a]} />
          </View>
          <DurationInput label="Duración mínima" value={durMin} onChange={setDurMin} />
          <DurationInput label="Duración máxima" value={durMax} onChange={setDurMax} />
          <Text style={styles.helperText}>La clienta ve el rango; la agenda reserva la máxima más el tiempo de limpieza.</Text>
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Foto de referencia</Text>
            {imageUrl ? <Image source={{ uri: imageUrl }} style={styles.previewImage} /> : <Text style={styles.helperText}>Sin foto de referencia.</Text>}
            <View style={styles.rowBtns}>
              <Button title={imageUrl ? 'Cambiar foto' : 'Agregar foto'} variant="secondary" onPress={onPick} style={{ flex: 1 }} />
              {imageUrl ? <Button title="Quitar" variant="ghost" onPress={() => setImageUrl(null)} style={{ flex: 1 }} /> : null}
            </View>
          </View>
          {!!err && <Text style={styles.error}>{err}</Text>}
          {!!msg && <Text style={styles.success}>{msg}</Text>}
          <View style={styles.rowBtns}>
            <Button title="Cancelar" variant="ghost" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            <Button title={saveMutation.isPending ? 'Guardando...' : 'Guardar cambios'} onPress={onSave} loading={saveMutation.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function ManageCatalogScreen() {
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const role = String(user?.role ?? '').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const [serviceMsg, setServiceMsg] = useState<string | null>(null);
  const [serviceErr, setServiceErr] = useState<string | null>(null);
  const [effectMsg, setEffectMsg] = useState<string | null>(null);
  const [effectErr, setEffectErr] = useState<string | null>(null);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [configErr, setConfigErr] = useState<string | null>(null);
  const [textsMsg, setTextsMsg] = useState<string | null>(null);
  const [textsErr, setTextsErr] = useState<string | null>(null);
  const [scheduleMsg, setScheduleMsg] = useState<string | null>(null);
  const [scheduleErr, setScheduleErr] = useState<string | null>(null);
  const [newServiceImage, setNewServiceImage] = useState<string | null>(null);

  const [depositAmount, setDepositAmount] = useState('5.00');
  const [recipientIdNumber, setRecipientIdNumber] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [instructions, setInstructions] = useState('');
  const [accounts, setAccounts] = useState<EditableAccount[]>([]);
  const [shifts, setShifts] = useState<EditableShift[]>([]);

  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlotRecord[]>([]);
  const [scheduleDate, setScheduleDate] = useState<string>(
    DateTime.now().setZone(env.studioTimeZone).toISODate() ?? new Date().toISOString().slice(0, 10),
  );
  const [newBlockedDate, setNewBlockedDate] = useState('');

  const [brandName, setBrandName] = useState('Nb_nails');
  const [homeWelcomeTitle, setHomeWelcomeTitle] = useState('');
  const [homeWelcomeSubtitle, setHomeWelcomeSubtitle] = useState('');
  const [profileDescription, setProfileDescription] = useState('');
  const [healthNotice, setHealthNotice] = useState('');
  const [punctualityPolicy, setPunctualityPolicy] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [adminWhatsappPhone, setAdminWhatsappPhone] = useState('');
  const [manicuristWhatsappPhone, setManicuristWhatsappPhone] = useState('');

  const studioConfigQuery = useQuery({
    queryKey: ['studio-config'],
    queryFn: getStudioConfig,
  });

  const servicesQuery = useQuery({
    queryKey: ['catalog', 'services', 'manage'],
    queryFn: () => getServices({ includeInactive: true }),
  });

  useEffect(() => {
    const cfg = studioConfigQuery.data;
    if (!cfg) return;
    setDepositAmount(String(cfg.depositAmount ?? 5));
    setRecipientIdNumber(cfg.recipientIdNumber || cfg.idNumber || '');
    setRecipientEmail(cfg.recipientEmail || '');
    setInstructions(cfg.instructions || '');

    const srcAccounts = (cfg.accounts && cfg.accounts.length > 0)
      ? cfg.accounts
      : [{
          bankName: cfg.bankName || '',
          accountType: cfg.accountType || '',
          accountNumber: cfg.accountNumber || '',
          accountHolder: cfg.accountHolder || '',
          idNumber: cfg.idNumber || cfg.recipientIdNumber || '',
          email: cfg.recipientEmail || '',
          active: true,
        }];
    setAccounts(
      srcAccounts.map((a, idx) => ({
        _localId: a.id || `loaded-acc-${idx}-${Date.now()}`,
        id: a.id,
        bankName: a.bankName || '',
        accountType: a.accountType || '',
        accountNumber: a.accountNumber || '',
        accountHolder: a.accountHolder || '',
        idNumber: a.idNumber || '',
        email: a.email || '',
        active: a.active !== false,
      })),
    );

    const srcShifts = (cfg.shifts && cfg.shifts.length > 0)
      ? cfg.shifts
      : [
          { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
          { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
          { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
          { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
        ];
    setShifts(
      srcShifts.map((s, idx) => ({
        _localId: `loaded-shift-${idx}-${Date.now()}`,
        start: s.start || '',
        end: s.end || '',
        label: s.label || `${s.start} - ${s.end}`,
        active: s.active !== false,
      })),
    );

    setBlockedDates(Array.isArray(cfg.blockedDates) ? cfg.blockedDates : []);
    setBlockedSlots(Array.isArray(cfg.blockedSlots) ? cfg.blockedSlots : []);

    setBrandName(cfg.brandName || 'Nb_nails');
    setHomeWelcomeTitle(cfg.homeWelcomeTitle || '');
    setHomeWelcomeSubtitle(cfg.homeWelcomeSubtitle || '');
    setProfileDescription(cfg.profileDescription || '');
    setHealthNotice(cfg.healthNotice || '');
    setPunctualityPolicy(cfg.punctualityPolicy || '');
    setContactInfo(cfg.contactInfo || '');
    setAdminWhatsappPhone(cfg.adminWhatsappPhone || '');
    setManicuristWhatsappPhone(cfg.manicuristWhatsappPhone || '');
  }, [studioConfigQuery.data]);

  const serviceForm = useForm<ServiceForm>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: '',
      category: 'SEMI_PERMANENT',
      description: '',
      area: 'HANDS',
      basePrice: '',
      durationMinMin: '',
      durationMaxMin: '',
      removalPrice: '',
      removalDurationMin: '',
    },
  });

  const effectForm = useForm<EffectForm>({
    resolver: zodResolver(effectSchema),
    defaultValues: {
      name: '',
      type: 'EFFECT',
      price: '',
    },
  });

  const invalidateCatalog = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['catalog'] }),
      queryClient.invalidateQueries({ queryKey: ['catalog', 'services', 'manage'] }),
    ]);
  };

  const createServiceMutation = useMutation({
    mutationFn: createService,
    onSuccess: async () => {
      setServiceErr(null);
      setServiceMsg('Servicio creado correctamente.');
      serviceForm.reset({
        name: '',
        category: serviceForm.getValues('category'),
        area: serviceForm.getValues('area'),
        description: '',
        basePrice: '',
        durationMinMin: '',
        durationMaxMin: '',
        removalPrice: '',
        removalDurationMin: '',
      });
      setNewServiceImage(null);
      await invalidateCatalog();
    },
    onError: (e) => {
      setServiceMsg(null);
      setServiceErr(e instanceof ApiError ? e.message : 'No se pudo crear el servicio.');
    },
  });

  const createEffectMutation = useMutation({
    mutationFn: createEffect,
    onSuccess: async () => {
      setEffectErr(null);
      setEffectMsg('Efecto/adicional creado correctamente.');
      effectForm.reset({ name: '', type: effectForm.getValues('type'), price: '' });
      await invalidateCatalog();
    },
    onError: (e) => {
      setEffectMsg(null);
      setEffectErr(e instanceof ApiError ? e.message : 'No se pudo crear el efecto/adicional.');
    },
  });

  const saveConfigMutation = useMutation({
    mutationFn: (payload: Partial<StudioConfigRecord>) => updateStudioConfig(payload),
    onSuccess: async () => {
      setConfigErr(null);
      setConfigMsg('Configuración guardada correctamente (depósito, cuentas, turnos y agenda).');
      setScheduleErr(null);
      setScheduleMsg('Días de atención y bloqueos guardados correctamente.');
      await queryClient.invalidateQueries({ queryKey: ['studio-config'] });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : 'No se pudo guardar la configuración.';
      setConfigMsg(null);
      setConfigErr(msg);
      setScheduleMsg(null);
      setScheduleErr(msg);
    },
  });

  const saveTextsMutation = useMutation({
    mutationFn: (payload: Partial<StudioConfigRecord>) => updateStudioConfig(payload),
    onSuccess: async () => {
      setTextsErr(null);
      setTextsMsg('Textos y mensajes guardados correctamente.');
      await queryClient.invalidateQueries({ queryKey: ['studio-config'] });
    },
    onError: (e) => {
      setTextsMsg(null);
      setTextsErr(e instanceof ApiError ? e.message : 'No se pudieron guardar los textos.');
    },
  });

  const onCreateService = (values: ServiceForm) => {
    setServiceMsg(null);
    setServiceErr(null);
    const durationMinMin = parseNumber(values.durationMinMin);
    const durationMaxMin = parseNumber(values.durationMaxMin);
    confirmShortDurations([durationMinMin, durationMaxMin], () =>
      createServiceMutation.mutate({
        name: values.name.trim(),
        category: values.category,
        description: values.description?.trim() || null,
        imageUrl: newServiceImage,
        basePrice: parseNumber(values.basePrice),
        area: values.area,
        durationMinMin,
        durationMaxMin,
        removalPrice: values.removalPrice ? parseNumber(values.removalPrice) : 0,
        removalDurationMin: values.removalDurationMin ? parseNumber(values.removalDurationMin) : 0,
        active: true,
      }),
    );
  };

  const onCreateEffect = (values: EffectForm) => {
    setEffectMsg(null);
    setEffectErr(null);
    createEffectMutation.mutate({
      name: values.name.trim(),
      type: values.type,
      price: parseNumber(values.price),
      durationMin: 0, // efectos y adicionales solo cambian el precio; no alargan la cita
      active: true,
    });
  };

  const updateAccount = (localId: string, patch: Partial<EditableAccount>) => {
    setAccounts((prev) => prev.map((a) => (a._localId === localId ? { ...a, ...patch } : a)));
  };

  const addAccount = () => {
    setAccounts((prev) => [
      ...prev,
      {
        _localId: newLocalId('acc'),
        bankName: '',
        accountType: '',
        accountNumber: '',
        accountHolder: '',
        idNumber: '',
        email: '',
        active: true,
      },
    ]);
  };

  const removeAccount = (localId: string) => {
    setAccounts((prev) => prev.filter((a) => a._localId !== localId));
  };

  const updateShift = (localId: string, patch: Partial<EditableShift>) => {
    setShifts((prev) => prev.map((s) => (s._localId === localId ? { ...s, ...patch } : s)));
  };

  const addShift = () => {
    setShifts((prev) => [
      ...prev,
      { _localId: newLocalId('shift'), start: '', end: '', label: '', active: true },
    ]);
  };

  const removeShift = (localId: string) => {
    setShifts((prev) => prev.filter((s) => s._localId !== localId));
  };

  const cleanShifts = (): StudioShiftRecord[] =>
    shifts
      .map((s) => ({
        start: s.start.trim(),
        end: s.end.trim(),
        label: (s.label || `${s.start.trim()} - ${s.end.trim()}`).trim(),
        active: s.active !== false,
      }))
      .filter((s) => /^\d{2}:\d{2}$/.test(s.start) && /^\d{2}:\d{2}$/.test(s.end));

  const cleanBlockedDates = (): string[] =>
    [...new Set(blockedDates.map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();

  const cleanBlockedSlots = (): BlockedSlotRecord[] => {
    const out: BlockedSlotRecord[] = [];
    const seen = new Set<string>();
    for (const s of blockedSlots) {
      const date = String(s.date || '').trim();
      const startTime = String(s.startTime || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(startTime)) continue;
      const key = `${date}|${startTime}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ date, startTime });
    }
    return out.sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)));
  };

  const buildConfigPayload = (): Partial<StudioConfigRecord> | null => {
    const amount = parseNumber(depositAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setConfigErr('Ingresa un monto de depósito válido.');
      return null;
    }
    const cleanAccounts = accounts
      .map((a) => ({
        id: a.id,
        bankName: a.bankName.trim(),
        accountType: a.accountType.trim(),
        accountNumber: a.accountNumber.trim(),
        accountHolder: a.accountHolder.trim(),
        idNumber: a.idNumber?.trim() || undefined,
        email: a.email?.trim() || undefined,
        active: a.active !== false,
      }))
      .filter((a) => a.bankName || a.accountType || a.accountNumber || a.accountHolder);

    if (cleanAccounts.length === 0) {
      setConfigErr('Agrega al menos una cuenta bancaria.');
      return null;
    }

    const cleanedShifts = cleanShifts();
    if (cleanedShifts.length === 0) {
      setConfigErr('Configura al menos un turno válido (formato HH:mm, por ejemplo 08:00 - 11:00).');
      return null;
    }

    const primary = cleanAccounts[0];
    return {
      depositAmount: amount,
      recipientIdNumber: recipientIdNumber.trim(),
      recipientEmail: recipientEmail.trim(),
      instructions: instructions.trim(),
      accounts: cleanAccounts,
      shifts: cleanedShifts,
      blockedDates: cleanBlockedDates(),
      blockedSlots: cleanBlockedSlots(),
      bankName: primary.bankName,
      accountHolder: primary.accountHolder,
      accountNumber: primary.accountNumber,
      accountType: primary.accountType,
      idNumber: recipientIdNumber.trim() || primary.idNumber || '',
      adminWhatsappPhone: adminWhatsappPhone.trim(),
      manicuristWhatsappPhone: manicuristWhatsappPhone.trim(),
    } as any;
  };

  const onSaveConfig = () => {
    setConfigMsg(null);
    setConfigErr(null);
    setScheduleMsg(null);
    setScheduleErr(null);
    const payload = buildConfigPayload();
    if (!payload) return;
    saveConfigMutation.mutate(payload);
  };

  const onSaveTexts = () => {
    setTextsMsg(null);
    setTextsErr(null);
    saveTextsMutation.mutate({
      brandName: brandName.trim() || 'Nb_nails',
      homeWelcomeTitle: homeWelcomeTitle.trim(),
      homeWelcomeSubtitle: homeWelcomeSubtitle.trim(),
      profileDescription: profileDescription.trim(),
      healthNotice: healthNotice.trim(),
      punctualityPolicy: punctualityPolicy.trim(),
      contactInfo: contactInfo.trim(),
      adminWhatsappPhone: adminWhatsappPhone.trim(),
      manicuristWhatsappPhone: manicuristWhatsappPhone.trim(),
    });
  };

  const onPickNewServiceImage = async () => {
    const img = await pickImageDataUrl();
    if (img) setNewServiceImage(img);
  };

  const addBlockedDate = () => {
    setScheduleMsg(null);
    setScheduleErr(null);
    const d = newBlockedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      setScheduleErr('Ingresa una fecha válida en formato YYYY-MM-DD.');
      return;
    }
    setBlockedDates((prev) => [...new Set([...prev, d])].sort());
    setNewBlockedDate('');
  };

  const removeBlockedDate = (date: string) => {
    setBlockedDates((prev) => prev.filter((d) => d !== date));
  };

  const toggleBlockedSlotForDate = (date: string, startTime: string) => {
    setBlockedSlots((prev) => {
      const exists = prev.some((s) => s.date === date && s.startTime === startTime);
      if (exists) return prev.filter((s) => !(s.date === date && s.startTime === startTime));
      return [...prev, { date, startTime }];
    });
  };

  const managedServices = servicesQuery.data ?? [];
  const configuredShiftsForDate = useMemo(() => cleanShifts(), [shifts]);

  if (authLoading) {
    return (
      <Screen scroll={false}>
        <View style={styles.accessStateBox}>
          <ActivityIndicator size="large" color={colors.gold} />
          <Text style={styles.helperText}>Verificando acceso…</Text>
        </View>
      </Screen>
    );
  }

  if (!isAdmin) {
    return (
      <Screen>
        <View style={styles.accessDeniedCard}>
          <Text style={styles.accessDeniedTitle}>Acceso exclusivo para Administración</Text>
          <Text style={styles.helperText}>
            Esta sección está reservada para la administración del estudio. No tienes permisos para editar configuración, cuentas, turnos, textos ni catálogo.
          </Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>{(brandName || 'Nb_nails')} · Gestión</Text>
        <Text style={styles.title}>Catálogo y configuración</Text>
        <Text style={styles.text}>
          Gestiona servicios, fotos de referencia, efectos/adicionales, turnos, agenda (días/fechas bloqueadas), configuración de depósito/cuentas y los textos de la app.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Agregar nuevo servicio</Text>
        <View style={styles.form}>
          <Controller
            control={serviceForm.control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Nombre del servicio *" value={value} onBlur={onBlur} onChangeText={onChange} error={serviceForm.formState.errors.name?.message} />
            )}
          />
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Zona *</Text>
            <Controller
              control={serviceForm.control}
              name="area"
              render={({ field: { value, onChange } }) => (
                <SelectChips<ServiceArea> value={value} options={AREAS} onChange={onChange} getLabel={(a) => AREA_LABELS[a]} />
              )}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Categoría *</Text>
            <Controller
              control={serviceForm.control}
              name="category"
              render={({ field: { value, onChange } }) => (
                <SelectChips<ServiceCategory> value={value} options={CATEGORIES} onChange={onChange} getLabel={(c) => CATEGORY_LABELS[c]} />
              )}
            />
          </View>
          <Controller
            control={serviceForm.control}
            name="description"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Descripción" value={value} onBlur={onBlur} onChangeText={onChange} multiline error={serviceForm.formState.errors.description?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="basePrice"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio base ($) *" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={serviceForm.formState.errors.basePrice?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="durationMinMin"
            render={({ field: { onChange, value } }) => (
              <DurationInput label="Duración mínima *" value={value} onChange={onChange} error={serviceForm.formState.errors.durationMinMin?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="durationMaxMin"
            render={({ field: { onChange, value } }) => (
              <DurationInput label="Duración máxima *" value={value} onChange={onChange} error={serviceForm.formState.errors.durationMaxMin?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="removalPrice"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio retiro ($, opcional)" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={serviceForm.formState.errors.removalPrice?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="removalDurationMin"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Duración retiro (min, opcional)" keyboardType="number-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={serviceForm.formState.errors.removalDurationMin?.message} />
            )}
          />
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Foto de referencia</Text>
            {newServiceImage ? <Image source={{ uri: newServiceImage }} style={styles.previewImage} /> : <Text style={styles.helperText}>Puedes agregar una foto de referencia desde tu galería.</Text>}
            <View style={styles.rowBtns}>
              <Button title={newServiceImage ? 'Cambiar foto' : 'Agregar foto'} variant="secondary" onPress={onPickNewServiceImage} style={{ flex: 1 }} />
              {newServiceImage ? <Button title="Quitar" variant="ghost" onPress={() => setNewServiceImage(null)} style={{ flex: 1 }} /> : null}
            </View>
          </View>
          {!!serviceErr && <Text style={styles.error}>{serviceErr}</Text>}
          {!!serviceMsg && <Text style={styles.success}>{serviceMsg}</Text>}
          <Button
            title={createServiceMutation.isPending ? 'Guardando...' : 'Crear servicio'}
            onPress={serviceForm.handleSubmit(onCreateService)}
            loading={createServiceMutation.isPending}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Servicios existentes (editar foto, nombre, precio y duración)</Text>
        {servicesQuery.isLoading ? (
          <Text style={styles.helperText}>Cargando servicios…</Text>
        ) : managedServices.length === 0 ? (
          <Text style={styles.helperText}>No hay servicios registrados.</Text>
        ) : (
          <View style={{ gap: spacing.md }}>
            {managedServices.map((s) => (
              <ServiceEditor key={s.id} service={s} onSaved={invalidateCatalog} />
            ))}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Agregar efecto / adicional</Text>
        <View style={styles.form}>
          <Controller
            control={effectForm.control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Nombre *" value={value} onBlur={onBlur} onChangeText={onChange} error={effectForm.formState.errors.name?.message} />
            )}
          />
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Tipo *</Text>
            <Controller
              control={effectForm.control}
              name="type"
              render={({ field: { value, onChange } }) => (
                <SelectChips<EffectType>
                  value={value}
                  options={EFFECT_TYPES.map((t) => t.value)}
                  onChange={onChange}
                  getLabel={(v) => EFFECT_TYPES.find((t) => t.value === v)?.label ?? v}
                />
              )}
            />
          </View>
          <Controller
            control={effectForm.control}
            name="price"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio extra ($) *" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={effectForm.formState.errors.price?.message} />
            )}
          />
          <Text style={styles.helperText}>Los efectos y adicionales solo suman al precio; la duración la define cada servicio.</Text>
          {!!effectErr && <Text style={styles.error}>{effectErr}</Text>}
          {!!effectMsg && <Text style={styles.success}>{effectMsg}</Text>}
          <Button
            title={createEffectMutation.isPending ? 'Guardando...' : 'Crear efecto/adicional'}
            onPress={effectForm.handleSubmit(onCreateEffect)}
            loading={createEffectMutation.isPending}
          />
        </View>
      </View>

      <CatalogExtrasEditor />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Configuración de Depósito, Cuentas y Turnos</Text>
        <Text style={styles.helperText}>
          Define el depósito, las cuentas bancarias y los turnos fijos del día. La agenda (días/fechas/turnos bloqueados) se configura en la sección siguiente y se guarda junto con esta configuración.
        </Text>
        {studioConfigQuery.isLoading ? (
          <Text style={styles.helperText}>Cargando configuración…</Text>
        ) : (
          <View style={styles.form}>
            <Input label="Monto del depósito requerido ($) *" keyboardType="decimal-pad" value={depositAmount} onChangeText={setDepositAmount} />
            <Input label="Cédula/RUC del titular (interbancario) *" value={recipientIdNumber} onChangeText={setRecipientIdNumber} />
            <Input label="Correo electrónico del titular/estudio" value={recipientEmail} onChangeText={setRecipientEmail} keyboardType="email-address" autoCapitalize="none" />
            <Input label="Instrucciones para la transferencia" value={instructions} onChangeText={setInstructions} multiline />

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Turnos fijos (web y reservas anteriores)</Text>
              <Text style={styles.helperText}>La app calcula las horas de inicio con el «Horario de atención». Estos turnos solo los usa la reserva web. Formato HH:mm.</Text>
              {shifts.map((s, idx) => (
                <View key={s._localId} style={styles.accountEditor}>
                  <View style={styles.accountHeader}>
                    <Text style={styles.accountEditorTitle}>Turno {idx + 1}</Text>
                    <Button title="Eliminar" variant="danger" onPress={() => removeShift(s._localId)} style={styles.smallBtn} />
                  </View>
                  <View style={styles.rowBtns}>
                    <View style={{ flex: 1 }}>
                      <Input label="Inicio (HH:mm)" value={s.start} onChangeText={(v) => updateShift(s._localId, { start: v })} placeholder="08:00" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Input label="Fin (HH:mm)" value={s.end} onChangeText={(v) => updateShift(s._localId, { end: v })} placeholder="11:00" />
                    </View>
                  </View>
                  <Input label="Etiqueta (opcional)" value={s.label || ''} onChangeText={(v) => updateShift(s._localId, { label: v })} placeholder={`${s.start || '08:00'} - ${s.end || '11:00'}`} />
                </View>
              ))}
              <Button title="Agregar turno" variant="secondary" onPress={addShift} />
            </View>

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Cuentas bancarias</Text>
              {accounts.map((acc, idx) => (
                <View key={acc._localId} style={styles.accountEditor}>
                  <View style={styles.accountHeader}>
                    <Text style={styles.accountEditorTitle}>Cuenta {idx + 1}</Text>
                    <Button title="Eliminar" variant="danger" onPress={() => removeAccount(acc._localId)} style={styles.smallBtn} />
                  </View>
                  <Input label="Banco" value={acc.bankName} onChangeText={(v) => updateAccount(acc._localId, { bankName: v })} />
                  <Input label="Tipo de cuenta" value={acc.accountType} onChangeText={(v) => updateAccount(acc._localId, { accountType: v })} />
                  <Input label="Número de cuenta" value={acc.accountNumber} onChangeText={(v) => updateAccount(acc._localId, { accountNumber: v })} />
                  <Input label="Titular/Beneficiario" value={acc.accountHolder} onChangeText={(v) => updateAccount(acc._localId, { accountHolder: v })} />
                  <Input label="Cédula/RUC (opcional)" value={acc.idNumber || ''} onChangeText={(v) => updateAccount(acc._localId, { idNumber: v })} />
                  <Input label="Correo (opcional)" value={acc.email || ''} onChangeText={(v) => updateAccount(acc._localId, { email: v })} keyboardType="email-address" autoCapitalize="none" />
                </View>
              ))}
              <Button title="Agregar cuenta bancaria" variant="secondary" onPress={addAccount} />
            </View>

            {!!configErr && <Text style={styles.error}>{configErr}</Text>}
            {!!configMsg && <Text style={styles.success}>{configMsg}</Text>}
            <Button
              title={saveConfigMutation.isPending ? 'Guardando...' : 'Guardar configuración (depósito, cuentas, turnos y agenda)'}
              onPress={onSaveConfig}
              loading={saveConfigMutation.isPending}
            />
          </View>
        )}
      </View>

      <OpeningHoursEditor config={studioConfigQuery.data} services={managedServices} />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Fechas y Turnos Bloqueados</Text>
        <Text style={styles.helperText}>
          Bloquea fechas completas sin atención y bloquea/habilita turnos individuales por fecha. Los días de la semana y sus horas se configuran en «Horario de atención».
        </Text>

        <View style={styles.form}>
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Fechas bloqueadas / sin atención (día completo)</Text>
            <View style={styles.rowBtns}>
              <View style={{ flex: 1 }}>
                <Input label="Fecha (YYYY-MM-DD)" value={newBlockedDate} onChangeText={setNewBlockedDate} placeholder="2026-12-25" autoCapitalize="none" />
              </View>
              <Button title="Agregar fecha" variant="secondary" onPress={addBlockedDate} style={{ alignSelf: 'flex-end', marginBottom: 2 }} />
            </View>
            {blockedDates.length === 0 ? (
              <Text style={styles.helperText}>No hay fechas bloqueadas.</Text>
            ) : (
              <View style={{ gap: 8 }}>
                {blockedDates.map((d) => (
                  <View key={d} style={styles.blockedDateRow}>
                    <Text style={styles.blockedDateText}>{d}</Text>
                    <Button title="Quitar" variant="danger" onPress={() => removeBlockedDate(d)} style={styles.smallBtn} />
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Bloqueo individual de turnos por fecha</Text>
            <Input
              label="Fecha para gestionar turnos (YYYY-MM-DD)"
              value={scheduleDate}
              onChangeText={setScheduleDate}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
            />
            {!/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate.trim()) ? (
              <Text style={styles.helperText}>Ingresa una fecha válida para ver y bloquear/habilitar los turnos configurados.</Text>
            ) : configuredShiftsForDate.length === 0 ? (
              <Text style={styles.helperText}>No hay turnos configurados. Agrega turnos en la sección de configuración.</Text>
            ) : (
              <View style={{ gap: 8 }}>
                {configuredShiftsForDate.map((s) => {
                  const blocked = blockedSlots.some((bs) => bs.date === scheduleDate.trim() && bs.startTime === s.start);
                  const label = s.label || `${s.start} - ${s.end}`;
                  return (
                    <View key={`${s.start}-${s.end}`} style={styles.slotToggleRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.slotToggleTitle}>{label}</Text>
                        <Text style={styles.slotToggleMeta}>{blocked ? 'Marcado como no disponible para esta fecha' : 'Disponible (si el día está activo y sin cita)'}</Text>
                      </View>
                      <Button
                        title={blocked ? 'Habilitar turno' : 'Bloquear turno'}
                        variant={blocked ? 'secondary' : 'danger'}
                        onPress={() => toggleBlockedSlotForDate(scheduleDate.trim(), s.start)}
                        style={styles.slotToggleBtn}
                      />
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {!!scheduleErr && <Text style={styles.error}>{scheduleErr}</Text>}
          {!!scheduleMsg && <Text style={styles.success}>{scheduleMsg}</Text>}
          <Button
            title={saveConfigMutation.isPending ? 'Guardando...' : 'Guardar días, fechas y turnos bloqueados'}
            onPress={onSaveConfig}
            loading={saveConfigMutation.isPending}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Personalización de Textos y Mensajes de la App</Text>
        <Text style={styles.helperText}>
          Edita y guarda en vivo el nombre del estudio, los mensajes de Inicio y Perfil, los avisos del estudio y los datos de contacto/redes públicos. La ubicación del local tiene su propia sección al final.
        </Text>
        <View style={styles.form}>
          <Input label="Nombre del estudio / marca" value={brandName} onChangeText={setBrandName} placeholder="Nb_nails" />
          <Input label="Mensaje de bienvenida (Inicio) - Título" value={homeWelcomeTitle} onChangeText={setHomeWelcomeTitle} placeholder="Bienvenida a tu espacio" />
          <Input label="Mensaje de bienvenida (Inicio) - Subtítulo" value={homeWelcomeSubtitle} onChangeText={setHomeWelcomeSubtitle} multiline placeholder="Texto de bienvenida para la pantalla de inicio" />
          <Input label="Descripción de la pantalla de Perfil" value={profileDescription} onChangeText={setProfileDescription} multiline placeholder="Mensaje descriptivo del perfil" />
          <Input label="Aviso de salud / alergias (Perfil)" value={healthNotice} onChangeText={setHealthNotice} multiline placeholder="Indica el aviso de salud y alergias" />
          <Input label="Política de puntualidad / reglas del estudio" value={punctualityPolicy} onChangeText={setPunctualityPolicy} multiline placeholder="Ej. Si llegas más de 10 minutos atrasada..." />
          <Input
            label="Contacto / zona general / redes (público, sin dirección exacta)"
            value={contactInfo}
            onChangeText={setContactInfo}
            multiline
            placeholder="Ej. WhatsApp/Instagram (sin dirección exacta)"
          />
          <Text style={styles.helperText}>
            No incluyas la dirección exacta del salón en la información pública. La ubicación exacta se revela a la clienta únicamente tras validar el depósito.
          </Text>

          <View style={styles.privateLocationBox}>
            <Text style={styles.privateLocationTitle}>WhatsApp del estudio (recordatorios 1h antes)</Text>
            <Text style={styles.helperText}>
              Configura los números que recibirán recordatorios automáticos por WhatsApp 1 hora antes de cada cita confirmada. Usa formato internacional (ej. Ecuador: +5939XXXXXXXX).
            </Text>
            <Input
              label="WhatsApp de la Administradora"
              value={adminWhatsappPhone}
              onChangeText={setAdminWhatsappPhone}
              keyboardType="phone-pad"
              placeholder="+5939XXXXXXXX"
              autoCapitalize="none"
            />
            <Input
              label="WhatsApp de la Manicurista"
              value={manicuristWhatsappPhone}
              onChangeText={setManicuristWhatsappPhone}
              keyboardType="phone-pad"
              placeholder="+5939XXXXXXXX"
              autoCapitalize="none"
            />
          </View>

          {!!textsErr && <Text style={styles.error}>{textsErr}</Text>}
          {!!textsMsg && <Text style={styles.success}>{textsMsg}</Text>}
          <Button
            title={saveTextsMutation.isPending ? 'Guardando...' : 'Guardar textos y mensajes'}
            onPress={onSaveTexts}
            loading={saveTextsMutation.isPending}
          />
        </View>
      </View>

      <SalonLocationEditor config={studioConfigQuery.data} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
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
  text: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.text,
    marginTop: 6,
    lineHeight: 22,
  },
  helperText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.sm,
    color: colors.textMuted,
    lineHeight: 20,
  },
  card: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.md,
    color: colors.cacao,
  },
  form: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  label: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  chipInactive: {
    backgroundColor: colors.nude,
    borderColor: colors.borderGold,
  },
  chipText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  chipTextInactive: {
    color: colors.cacao,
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
  accountEditor: {
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  accountHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  accountEditorTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  smallBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  previewImage: {
    width: '100%',
    height: 160,
    borderRadius: radius.md,
    backgroundColor: colors.nude,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  rowBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  existingItem: {
    borderWidth: 1,
    borderColor: colors.borderGold,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.nude,
    gap: spacing.sm,
  },
  existingTop: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  existingThumb: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    backgroundColor: colors.pearl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
  },
  existingThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbPlaceholderText: {
    fontFamily: typography.fontFamily.sans,
    fontSize: 10,
    color: colors.textMuted,
    textAlign: 'center',
  },
  existingName: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  existingMeta: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.gold,
  },
  existingMetaSmall: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
  },
  privateLocationBox: {
    marginTop: 4,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
    gap: spacing.sm,
  },
  privateLocationTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  daysRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dayChip: {
    minWidth: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  dayChipInactive: {
    backgroundColor: colors.nude,
    borderColor: colors.borderGold,
  },
  dayChipText: {
    fontFamily: typography.fontFamily.sansSemiBold,
    fontSize: typography.size.xs,
  },
  dayChipTextActive: {
    color: '#FFFFFF',
  },
  dayChipTextInactive: {
    color: colors.cacao,
  },
  blockedDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
  },
  blockedDateText: {
    fontFamily: typography.fontFamily.sansMedium,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  slotToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGold,
    backgroundColor: colors.nude,
  },
  slotToggleTitle: {
    fontFamily: typography.fontFamily.sansBold,
    fontSize: typography.size.sm,
    color: colors.cacao,
  },
  slotToggleMeta: {
    fontFamily: typography.fontFamily.sans,
    fontSize: typography.size.xs,
    color: colors.textMuted,
    lineHeight: 18,
  },
  slotToggleBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  accessStateBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  accessDeniedCard: {
    backgroundColor: colors.pearl,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGoldSoft,
    gap: spacing.sm,
  },
  accessDeniedTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.size.lg,
    color: colors.cacao,
  },
});

import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { createService, getServices, updateService } from '@/features/catalog/api';
import { AREA_LABELS, CATEGORY_LABELS, serviceDurations } from '@/features/catalog/types';
import type { CatalogService, ServiceArea, ServiceCategory } from '@/features/catalog/types';
import { formatRange } from '@/features/cart/ui';
import { DurationInput } from '@/features/manage/DurationInput';
import { ApiError } from '@/api/client';
import { formatMoney } from '@/lib/format';
import { spacing } from '@/theme/theme';
import {
  Feedback,
  SelectChips,
  confirmShortDurations,
  durationRangeError,
  isPositiveInt,
  manageStyles as styles,
  parseNumber,
  pickImageDataUrl,
} from './shared';

const CATEGORIES: ServiceCategory[] = ['ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART'];
const AREAS: ServiceArea[] = ['HANDS', 'FEET'];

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

type ServiceForm = z.infer<typeof serviceSchema>;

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

  /** Al abrir la edición, el formulario parte de los datos actuales del servicio. */
  const startEditing = () => {
    setName(service.name);
    setBasePrice(String(service.basePrice));
    setArea(service.area ?? 'HANDS');
    setDurMin(String(serviceDurations(service).min));
    setDurMax(String(serviceDurations(service).max));
    setImageUrl(service.imageUrl ?? null);
    setMsg(null);
    setErr(null);
    setEditing(true);
  };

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
      setMsg(null);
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

  const shownImage = editing ? imageUrl : (service.imageUrl ?? null);

  return (
    <View style={styles.existingItem}>
      <View style={styles.existingTop}>
        {shownImage ? (
          <Image source={{ uri: shownImage }} style={styles.existingThumb} />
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
          <Button title="Editar servicio" variant="secondary" onPress={startEditing} style={{ flex: 1 }} />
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
          <Feedback error={err} success={msg} />
          <View style={styles.rowBtns}>
            <Button title="Cancelar" variant="ghost" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            <Button title={saveMutation.isPending ? 'Guardando...' : 'Guardar cambios'} onPress={onSave} loading={saveMutation.isPending} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Gestión → Servicios: crear un servicio y editar, activar o desactivar los existentes. */
export function ServicesSection() {
  const queryClient = useQueryClient();
  const [serviceMsg, setServiceMsg] = useState<string | null>(null);
  const [serviceErr, setServiceErr] = useState<string | null>(null);
  const [newServiceImage, setNewServiceImage] = useState<string | null>(null);

  const servicesQuery = useQuery({
    queryKey: ['catalog', 'services', 'manage'],
    queryFn: () => getServices({ includeInactive: true }),
  });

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

  const invalidateCatalog = async () => {
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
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

  const onPickNewServiceImage = async () => {
    const img = await pickImageDataUrl();
    if (img) setNewServiceImage(img);
  };

  const managedServices = servicesQuery.data ?? [];
  const errors = serviceForm.formState.errors;

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Servicios existentes (editar foto, nombre, precio y duración)</Text>
        {servicesQuery.isLoading ? (
          <Text style={styles.helperText}>Cargando servicios…</Text>
        ) : managedServices.length === 0 ? (
          <Text style={[styles.helperText, { textAlign: 'center' }]}>No hay servicios registrados.</Text>
        ) : (
          <View style={{ gap: spacing.md }}>
            {managedServices.map((s) => (
              <ServiceEditor key={s.id} service={s} onSaved={invalidateCatalog} />
            ))}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Agregar nuevo servicio</Text>
        <View style={styles.form}>
          <Controller
            control={serviceForm.control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Nombre del servicio *" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.name?.message} />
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
              <Input label="Descripción" value={value} onBlur={onBlur} onChangeText={onChange} multiline error={errors.description?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="basePrice"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio base ($) *" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.basePrice?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="durationMinMin"
            render={({ field: { onChange, value } }) => (
              <DurationInput label="Duración mínima *" value={value} onChange={onChange} error={errors.durationMinMin?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="durationMaxMin"
            render={({ field: { onChange, value } }) => (
              <DurationInput label="Duración máxima *" value={value} onChange={onChange} error={errors.durationMaxMin?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="removalPrice"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Precio retiro ($, opcional)" keyboardType="decimal-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.removalPrice?.message} />
            )}
          />
          <Controller
            control={serviceForm.control}
            name="removalDurationMin"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input label="Duración retiro (min, opcional)" keyboardType="number-pad" value={value} onBlur={onBlur} onChangeText={onChange} error={errors.removalDurationMin?.message} />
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
          <Feedback error={serviceErr} success={serviceMsg} />
          <Button
            title={createServiceMutation.isPending ? 'Guardando...' : 'Crear servicio'}
            onPress={serviceForm.handleSubmit(onCreateService)}
            loading={createServiceMutation.isPending}
          />
        </View>
      </View>
    </>
  );
}

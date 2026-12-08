/**
 * Secciones de Gestión que editan la configuración del estudio. Cada una guarda SOLO su parte
 * (PUT /studio-config conserva lo demás): antes un único botón guardaba anticipo, cuentas, turnos y bloqueos juntos.
 * Los campos, textos y validaciones son los mismos de la pantalla anterior.
 */
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { getServices } from '@/features/catalog/api';
import type { BankAccountRecord, BlockedSlotRecord, StudioConfigRecord, StudioShiftRecord } from '@/features/booking/types';
import { OpeningHoursEditor } from './OpeningHoursEditor';
import { SalonLocationEditor } from './SalonLocationEditor';
import { env } from '@/config/env';
import {
  Feedback,
  WithStudioConfig,
  manageStyles as styles,
  newLocalId,
  parseNumber,
  useSaveConfig,
  useStudioConfigQuery,
} from './shared';

interface EditableAccount extends BankAccountRecord {
  _localId: string;
}
interface EditableShift extends StudioShiftRecord {
  _localId: string;
}

const DEFAULT_SHIFTS: StudioShiftRecord[] = [
  { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
  { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
  { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
  { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
];

/** Turnos guardados con formato válido (los mismos que usa el bloqueo por fecha). */
function cleanShifts(shifts: StudioShiftRecord[]): StudioShiftRecord[] {
  return shifts
    .map((s) => ({
      start: (s.start || '').trim(),
      end: (s.end || '').trim(),
      label: (s.label || `${(s.start || '').trim()} - ${(s.end || '').trim()}`).trim(),
      active: s.active !== false,
    }))
    .filter((s) => /^\d{2}:\d{2}$/.test(s.start) && /^\d{2}:\d{2}$/.test(s.end));
}

function configShifts(cfg: StudioConfigRecord): StudioShiftRecord[] {
  return cfg.shifts && cfg.shifts.length > 0 ? cfg.shifts : DEFAULT_SHIFTS;
}

/* ───────────── Horario de atención ───────────── */

export function HoursSection() {
  const configQuery = useStudioConfigQuery();
  const servicesQuery = useQuery({
    queryKey: ['catalog', 'services', 'manage'],
    queryFn: () => getServices({ includeInactive: true }),
  });
  return <OpeningHoursEditor config={configQuery.data} services={servicesQuery.data ?? []} />;
}

/* ───────────── Ubicación del estudio ───────────── */

export function LocationSection() {
  const configQuery = useStudioConfigQuery();
  return <SalonLocationEditor config={configQuery.data} />;
}

/* ───────────── Cuentas bancarias y anticipo ───────────── */

export function PaymentSection() {
  return <WithStudioConfig>{(cfg) => <PaymentForm cfg={cfg} />}</WithStudioConfig>;
}

function PaymentForm({ cfg }: { cfg: StudioConfigRecord }) {
  const [depositAmount, setDepositAmount] = useState(String(cfg.depositAmount ?? 5));
  const [recipientIdNumber, setRecipientIdNumber] = useState(cfg.recipientIdNumber || cfg.idNumber || '');
  const [recipientEmail, setRecipientEmail] = useState(cfg.recipientEmail || '');
  const [instructions, setInstructions] = useState(cfg.instructions || '');
  const [accounts, setAccounts] = useState<EditableAccount[]>(() => {
    const src: BankAccountRecord[] =
      cfg.accounts && cfg.accounts.length > 0
        ? cfg.accounts
        : [
            {
              bankName: cfg.bankName || '',
              accountType: cfg.accountType || '',
              accountNumber: cfg.accountNumber || '',
              accountHolder: cfg.accountHolder || '',
              idNumber: cfg.idNumber || cfg.recipientIdNumber || '',
              email: cfg.recipientEmail || '',
              active: true,
            },
          ];
    return src.map((a, idx) => ({
      _localId: a.id || `loaded-acc-${idx}`,
      id: a.id,
      bankName: a.bankName || '',
      accountType: a.accountType || '',
      accountNumber: a.accountNumber || '',
      accountHolder: a.accountHolder || '',
      idNumber: a.idNumber || '',
      email: a.email || '',
      active: a.active !== false,
    }));
  });
  const { save, fail, msg, err, saving } = useSaveConfig('Anticipo y cuentas guardados correctamente.');

  const updateAccount = (localId: string, patch: Partial<EditableAccount>) => {
    setAccounts((prev) => prev.map((a) => (a._localId === localId ? { ...a, ...patch } : a)));
  };
  const addAccount = () => {
    setAccounts((prev) => [
      ...prev,
      { _localId: newLocalId('acc'), bankName: '', accountType: '', accountNumber: '', accountHolder: '', idNumber: '', email: '', active: true },
    ]);
  };
  const removeAccount = (localId: string) => setAccounts((prev) => prev.filter((a) => a._localId !== localId));

  const onSave = () => {
    const amount = parseNumber(depositAmount);
    if (!Number.isFinite(amount) || amount <= 0) return fail('Ingresa un monto de depósito válido.');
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
    if (cleanAccounts.length === 0) return fail('Agrega al menos una cuenta bancaria.');
    const primary = cleanAccounts[0];
    save({
      depositAmount: amount,
      recipientIdNumber: recipientIdNumber.trim(),
      recipientEmail: recipientEmail.trim(),
      instructions: instructions.trim(),
      accounts: cleanAccounts,
      // Campos de la cuenta principal que aún leen la web y las reservas anteriores
      bankName: primary.bankName,
      accountHolder: primary.accountHolder,
      accountNumber: primary.accountNumber,
      accountType: primary.accountType,
      idNumber: recipientIdNumber.trim() || primary.idNumber || '',
    });
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Anticipo y cuentas bancarias</Text>
      <Text style={styles.helperText}>Define el anticipo que paga la clienta al reservar y las cuentas donde lo transfiere.</Text>
      <View style={styles.form}>
        <Input label="Monto del depósito requerido ($) *" keyboardType="decimal-pad" value={depositAmount} onChangeText={setDepositAmount} />
        <Input label="Cédula/RUC del titular (interbancario) *" value={recipientIdNumber} onChangeText={setRecipientIdNumber} />
        <Input label="Correo electrónico del titular/estudio" value={recipientEmail} onChangeText={setRecipientEmail} keyboardType="email-address" autoCapitalize="none" />
        <Input label="Instrucciones para la transferencia" value={instructions} onChangeText={setInstructions} multiline />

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

        <Feedback error={err} success={msg} />
        <Button title={saving ? 'Guardando...' : 'Guardar anticipo y cuentas'} onPress={onSave} loading={saving} />
      </View>
    </View>
  );
}

/* ───────────── Turnos de la reserva web ───────────── */

export function WebShiftsSection() {
  return <WithStudioConfig>{(cfg) => <WebShiftsForm cfg={cfg} />}</WithStudioConfig>;
}

function WebShiftsForm({ cfg }: { cfg: StudioConfigRecord }) {
  const [shifts, setShifts] = useState<EditableShift[]>(() =>
    configShifts(cfg).map((s, idx) => ({
      _localId: `loaded-shift-${idx}`,
      start: s.start || '',
      end: s.end || '',
      label: s.label || `${s.start} - ${s.end}`,
      active: s.active !== false,
    })),
  );
  const { save, fail, msg, err, saving } = useSaveConfig('Turnos guardados correctamente.');

  const updateShift = (localId: string, patch: Partial<EditableShift>) => {
    setShifts((prev) => prev.map((s) => (s._localId === localId ? { ...s, ...patch } : s)));
  };
  const addShift = () => setShifts((prev) => [...prev, { _localId: newLocalId('shift'), start: '', end: '', label: '', active: true }]);
  const removeShift = (localId: string) => setShifts((prev) => prev.filter((s) => s._localId !== localId));

  const onSave = () => {
    const cleaned = cleanShifts(shifts);
    if (cleaned.length === 0) return fail('Configura al menos un turno válido (formato HH:mm, por ejemplo 08:00 - 11:00).');
    save({ shifts: cleaned });
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Turnos fijos (web y reservas anteriores)</Text>
      <Text style={styles.helperText}>La app calcula las horas de inicio con el «Horario de atención». Estos turnos solo los usa la reserva web. Formato HH:mm.</Text>
      <View style={styles.form}>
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
        <Feedback error={err} success={msg} />
        <Button title={saving ? 'Guardando...' : 'Guardar turnos'} onPress={onSave} loading={saving} />
      </View>
    </View>
  );
}

/* ───────────── Días y turnos bloqueados ───────────── */

export function BlockedSection() {
  return <WithStudioConfig>{(cfg) => <BlockedForm cfg={cfg} />}</WithStudioConfig>;
}

function BlockedForm({ cfg }: { cfg: StudioConfigRecord }) {
  const [blockedDates, setBlockedDates] = useState<string[]>(Array.isArray(cfg.blockedDates) ? cfg.blockedDates : []);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlotRecord[]>(Array.isArray(cfg.blockedSlots) ? cfg.blockedSlots : []);
  const [scheduleDate, setScheduleDate] = useState<string>(
    DateTime.now().setZone(env.studioTimeZone).toISODate() ?? new Date().toISOString().slice(0, 10),
  );
  const [newBlockedDate, setNewBlockedDate] = useState('');
  const { save, fail, msg, err, saving } = useSaveConfig('Días de atención y bloqueos guardados correctamente.');
  // Los turnos que se pueden bloquear son los guardados en "Turnos de la reserva web"
  const shifts = useMemo(() => cleanShifts(configShifts(cfg)), [cfg]);

  const addBlockedDate = () => {
    const d = newBlockedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return fail('Ingresa una fecha válida en formato YYYY-MM-DD.');
    setBlockedDates((prev) => [...new Set([...prev, d])].sort());
    setNewBlockedDate('');
  };
  const removeBlockedDate = (date: string) => setBlockedDates((prev) => prev.filter((d) => d !== date));
  const toggleBlockedSlotForDate = (date: string, startTime: string) => {
    setBlockedSlots((prev) => {
      const exists = prev.some((s) => s.date === date && s.startTime === startTime);
      if (exists) return prev.filter((s) => !(s.date === date && s.startTime === startTime));
      return [...prev, { date, startTime }];
    });
  };

  const onSave = () => {
    const cleanDates = [...new Set(blockedDates.map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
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
    out.sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)));
    save({ blockedDates: cleanDates, blockedSlots: out });
  };

  const day = scheduleDate.trim();

  return (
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
            <Text style={[styles.helperText, { textAlign: 'center' }]}>No hay fechas bloqueadas.</Text>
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
          <Input label="Fecha para gestionar turnos (YYYY-MM-DD)" value={scheduleDate} onChangeText={setScheduleDate} placeholder="YYYY-MM-DD" autoCapitalize="none" />
          {!/^\d{4}-\d{2}-\d{2}$/.test(day) ? (
            <Text style={styles.helperText}>Ingresa una fecha válida para ver y bloquear/habilitar los turnos configurados.</Text>
          ) : shifts.length === 0 ? (
            <Text style={[styles.helperText, { textAlign: 'center' }]}>No hay turnos configurados. Agrégalos en «Turnos de la reserva web».</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {shifts.map((s) => {
                const blocked = blockedSlots.some((bs) => bs.date === day && bs.startTime === s.start);
                return (
                  <View key={`${s.start}-${s.end}`} style={styles.slotToggleRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.slotToggleTitle}>{s.label || `${s.start} - ${s.end}`}</Text>
                      <Text style={styles.slotToggleMeta}>{blocked ? 'Marcado como no disponible para esta fecha' : 'Disponible (si el día está activo y sin cita)'}</Text>
                    </View>
                    <Button
                      title={blocked ? 'Habilitar turno' : 'Bloquear turno'}
                      variant={blocked ? 'secondary' : 'danger'}
                      onPress={() => toggleBlockedSlotForDate(day, s.start)}
                      style={styles.slotToggleBtn}
                    />
                  </View>
                );
              })}
            </View>
          )}
        </View>

        <Feedback error={err} success={msg} />
        <Button title={saving ? 'Guardando...' : 'Guardar días, fechas y turnos bloqueados'} onPress={onSave} loading={saving} />
      </View>
    </View>
  );
}

/* ───────────── Textos de la app ───────────── */

export function TextsSection() {
  return <WithStudioConfig>{(cfg) => <TextsForm cfg={cfg} />}</WithStudioConfig>;
}

function TextsForm({ cfg }: { cfg: StudioConfigRecord }) {
  const [brandName, setBrandName] = useState(cfg.brandName || 'Nb_nails');
  const [homeWelcomeTitle, setHomeWelcomeTitle] = useState(cfg.homeWelcomeTitle || '');
  const [homeWelcomeSubtitle, setHomeWelcomeSubtitle] = useState(cfg.homeWelcomeSubtitle || '');
  const [profileDescription, setProfileDescription] = useState(cfg.profileDescription || '');
  const [healthNotice, setHealthNotice] = useState(cfg.healthNotice || '');
  const [punctualityPolicy, setPunctualityPolicy] = useState(cfg.punctualityPolicy || '');
  const [contactInfo, setContactInfo] = useState(cfg.contactInfo || '');
  const [adminWhatsappPhone, setAdminWhatsappPhone] = useState(cfg.adminWhatsappPhone || '');
  const [manicuristWhatsappPhone, setManicuristWhatsappPhone] = useState(cfg.manicuristWhatsappPhone || '');
  const { save, msg, err, saving } = useSaveConfig('Textos y mensajes guardados correctamente.', 'No se pudieron guardar los textos.');

  const onSave = () =>
    save({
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

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Personalización de Textos y Mensajes de la App</Text>
      <Text style={styles.helperText}>
        Edita y guarda en vivo el nombre del estudio, los mensajes de Inicio y Perfil, los avisos del estudio y los datos de contacto/redes públicos. La ubicación del local tiene su propia sección.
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
          <Input label="WhatsApp de la Administradora" value={adminWhatsappPhone} onChangeText={setAdminWhatsappPhone} keyboardType="phone-pad" placeholder="+5939XXXXXXXX" autoCapitalize="none" />
          <Input label="WhatsApp de la Manicurista" value={manicuristWhatsappPhone} onChangeText={setManicuristWhatsappPhone} keyboardType="phone-pad" placeholder="+5939XXXXXXXX" autoCapitalize="none" />
        </View>

        <Feedback error={err} success={msg} />
        <Button title={saving ? 'Guardando...' : 'Guardar textos y mensajes'} onPress={onSave} loading={saving} />
      </View>
    </View>
  );
}

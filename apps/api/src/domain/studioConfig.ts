/**
 * Configuración del estudio: valores por defecto y normalización.
 * Movido sin cambios desde el antiguo store en memoria (P3; el store se borró en P7) para que lo usen el repositorio
 * de PostgreSQL y, hasta P7, el store en memoria.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- código heredado, se tipa en una tarea aparte */
import { normalizePhoneE164 } from '../utils/phone.js';
import type {
  StudioConfigRecord,
  BankAccountRecord,
  StudioShiftRecord,
  BlockedSlotRecord,
  OpeningHoursRecord,
} from '../types/index.js';

const DEFAULT_SHIFTS: StudioShiftRecord[] = [
  { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
  { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
  { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
  { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
];

const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5, 6]; // Lun-Sáb

const DEFAULT_BRAND_NAME = 'Nb_nails';
const DEFAULT_HOME_WELCOME_TITLE = 'Bienvenida a tu espacio';
const DEFAULT_HOME_WELCOME_SUBTITLE =
  'Desde aquí podrás acceder a tu perfil, catálogo, cotizador y dar seguimiento a tus citas con total comodidad.';
const DEFAULT_PROFILE_DESCRIPTION = 'Gestiona tu información personal y cuida tu bienestar en cada cita.';
const DEFAULT_HEALTH_NOTICE =
  'Por tu seguridad y bienestar, indícanos si presentas alergias (por ejemplo: a productos, monómero, acetona, látex, etc.).';
const DEFAULT_PUNCTUALITY_POLICY =
  'Si llegas más de 10 minutos atrasada a tu cita, perderás tu turno y el depósito no es reembolsable.';

function normalizeShift(raw: any, idx: number): StudioShiftRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const start = String(raw.start ?? '').trim();
  const end = String(raw.end ?? '').trim();
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return null;
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : `${start} - ${end}`;
  return { start, end, label, active: raw.active !== false, id: undefined } as StudioShiftRecord & { id?: string };
  void idx;
}

function normalizeWorkingDays(raw: any): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_WORKING_DAYS];
  const nums = raw
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const unique = [...new Set(nums)].sort((a, b) => a - b);
  return unique.length > 0 ? unique : [...DEFAULT_WORKING_DAYS];
}

function normalizeBlockedDates(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  const dates = raw
    .map((d) => String(d ?? '').trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return [...new Set(dates)].sort();
}

function normalizeBlockedSlots(raw: any): BlockedSlotRecord[] {
  if (!Array.isArray(raw)) return [];
  const slots = raw
    .filter((s) => s && typeof s === 'object')
    .map((s: any) => ({
      date: String(s.date ?? '').trim(),
      startTime: String(s.startTime ?? '').trim(),
    }))
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date) && /^\d{2}:\d{2}$/.test(s.startTime));
  const seen = new Set<string>();
  const out: BlockedSlotRecord[] = [];
  for (const s of slots) {
    const key = `${s.date}|${s.startTime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out.sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const SLOT_INTERVAL_OPTIONS = [15, 30, 60] as const;
export const PAYMENT_WINDOW_OPTIONS = [10, 15, 30] as const;
export const DEFAULT_SLOT_INTERVAL_MIN = 30;
export const DEFAULT_BUFFER_MIN = 15;
export const DEFAULT_PAYMENT_WINDOW_MIN = 15;
const DEFAULT_OPEN = '08:00';
const DEFAULT_CLOSE = '20:00';

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Entradas válidas (HH:mm, apertura < cierre), un día una sola vez, ordenadas por día. */
function normalizeOpeningHours(raw: any): OpeningHoursRecord[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<number, OpeningHoursRecord>();
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const day = Number(e.day);
    const open = String(e.open ?? '').trim();
    const close = String(e.close ?? '').trim();
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    if (!HHMM.test(open) || !HHMM.test(close) || hhmmToMinutes(open) >= hhmmToMinutes(close)) continue;
    byDay.set(day, { day, open, close });
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

/** Horario de un día a partir de los turnos activos (inicio del primero, fin del último), igual que la migración. */
function hoursFromShifts(shifts: StudioShiftRecord[]): { open: string; close: string } {
  const active = shifts.filter((s) => s.active !== false);
  if (active.length === 0) return { open: DEFAULT_OPEN, close: DEFAULT_CLOSE };
  const open = active.map((s) => s.start).sort()[0];
  const close = active.map((s) => s.end).sort().reverse()[0];
  return hhmmToMinutes(open) < hhmmToMinutes(close) ? { open, close } : { open: DEFAULT_OPEN, close: DEFAULT_CLOSE };
}

/**
 * Compatibilidad con la app/web viejas, que editan `workingDays` sin conocer `openingHours`:
 * si el cambio trae días pero no horario, se arma el horario con esos días, conservando las horas
 * de los días que ya existían (los días nuevos toman el horario del primer día abierto o de los turnos).
 */
export function reconcileOpeningHours(
  current: StudioConfigRecord,
  patch: Partial<StudioConfigRecord>,
): Partial<StudioConfigRecord> {
  if (patch.openingHours !== undefined || patch.workingDays === undefined) return patch;
  const days = normalizeWorkingDays(patch.workingDays);
  const existing = new Map(current.openingHours.map((h) => [h.day, h]));
  const template = current.openingHours[0] ?? { ...hoursFromShifts(current.shifts), day: -1 };
  const openingHours = days.map((day) => existing.get(day) ?? { day, open: template.open, close: template.close });
  return { ...patch, openingHours };
}

function pick<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  const n = Number(value);
  return (options as readonly number[]).includes(n) ? (n as T) : fallback;
}

export function normalizeStudioConfig(raw: Partial<StudioConfigRecord> | null | undefined): StudioConfigRecord {
  const base = (raw ?? {}) as any;
  const accountsInput = Array.isArray(base.accounts) ? (base.accounts as any[]) : [];
  let accounts: BankAccountRecord[] = accountsInput
    .filter((a) => a && typeof a === 'object')
    .map((a, idx) => ({
      id: typeof a.id === 'string' && a.id ? a.id : `acc-${idx + 1}`,
      bankName: String(a.bankName ?? ''),
      accountType: String(a.accountType ?? ''),
      accountNumber: String(a.accountNumber ?? ''),
      accountHolder: String(a.accountHolder ?? ''),
      idNumber: a.idNumber != null ? String(a.idNumber) : undefined,
      email: a.email != null ? String(a.email) : undefined,
      active: a.active !== false,
    }))
    .filter((a) => a.bankName || a.accountNumber || a.accountHolder);

  const legacyBankName = String(base.bankName ?? '');
  const legacyAccountHolder = String(base.accountHolder ?? '');
  const legacyAccountNumber = String(base.accountNumber ?? '');
  const legacyAccountType = String(base.accountType ?? '');
  const legacyIdNumber = String(base.idNumber ?? '');

  if (accounts.length === 0 && (legacyBankName || legacyAccountHolder || legacyAccountNumber)) {
    accounts = [
      {
        id: 'acc-1',
        bankName: legacyBankName,
        accountType: legacyAccountType,
        accountNumber: legacyAccountNumber,
        accountHolder: legacyAccountHolder,
        idNumber: legacyIdNumber || undefined,
        active: true,
      },
    ];
  }

  const primary = accounts.find((a) => a.active !== false) ?? accounts[0];
  const depositAmountNum = Number(base.depositAmount);
  const depositAmount = Number.isFinite(depositAmountNum) && depositAmountNum > 0 ? depositAmountNum : 5;

  const recipientIdNumber = String(base.recipientIdNumber ?? base.idNumber ?? primary?.idNumber ?? '');
  const recipientEmail = String(base.recipientEmail ?? primary?.email ?? '');

  const shiftsInput = Array.isArray(base.shifts) ? base.shifts : null;
  let shifts: StudioShiftRecord[] = [];
  if (shiftsInput) {
    shifts = shiftsInput
      .map((s: any, idx: number) => normalizeShift(s, idx))
      .filter((s: StudioShiftRecord | null): s is StudioShiftRecord => Boolean(s));
  }
  if (shifts.length === 0) shifts = DEFAULT_SHIFTS.map((s) => ({ ...s }));

  const brandName = String(base.brandName ?? '').trim() || DEFAULT_BRAND_NAME;
  const homeWelcomeTitle = String(base.homeWelcomeTitle ?? '').trim() || DEFAULT_HOME_WELCOME_TITLE;
  const homeWelcomeSubtitle = String(base.homeWelcomeSubtitle ?? '').trim() || DEFAULT_HOME_WELCOME_SUBTITLE;
  const profileDescription = String(base.profileDescription ?? '').trim() || DEFAULT_PROFILE_DESCRIPTION;
  const healthNotice = String(base.healthNotice ?? '').trim() || DEFAULT_HEALTH_NOTICE;
  const punctualityPolicy = String(base.punctualityPolicy ?? '').trim() || DEFAULT_PUNCTUALITY_POLICY;
  const contactInfo = String(base.contactInfo ?? '');
  const adminWhatsappPhone = normalizePhoneE164(String(base.adminWhatsappPhone ?? ''));
  const manicuristWhatsappPhone = normalizePhoneE164(String(base.manicuristWhatsappPhone ?? ''));
  const exactAddress = String(base.exactAddress ?? '');
  const arrivalReference = String(base.arrivalReference ?? '');
  const mapsUrl = String(base.mapsUrl ?? '');
  // Coordenadas: solo se guardan en pareja y dentro de rango; si no, ninguna.
  const lat = coord(base.salonLat, 90);
  const lng = coord(base.salonLng, 180);
  const hasCoords = lat !== null && lng !== null;

  let workingDays = normalizeWorkingDays(base.workingDays);
  const blockedDates = normalizeBlockedDates(base.blockedDates);
  const blockedSlots = normalizeBlockedSlots(base.blockedSlots);

  // Horario de atención: fuente de verdad de la agenda nueva. Sin datos, se arma con los días y turnos.
  let openingHours = normalizeOpeningHours(base.openingHours);
  if (openingHours.length === 0) {
    const { open, close } = hoursFromShifts(shifts);
    openingHours = workingDays.map((day) => ({ day, open, close }));
  } else {
    workingDays = openingHours.map((h) => h.day); // la web y los bloqueos viejos leen workingDays
  }
  const slotIntervalMin = pick(base.slotIntervalMin, SLOT_INTERVAL_OPTIONS, DEFAULT_SLOT_INTERVAL_MIN);
  const bufferRaw = Number(base.bufferMin);
  const bufferMin = Number.isInteger(bufferRaw) && bufferRaw >= 0 && bufferRaw <= 120 ? bufferRaw : DEFAULT_BUFFER_MIN;
  const paymentWindowMin = pick(base.paymentWindowMin, PAYMENT_WINDOW_OPTIONS, DEFAULT_PAYMENT_WINDOW_MIN);

  return {
    depositAmount,
    recipientIdNumber,
    recipientEmail,
    bankName: String(primary?.bankName ?? base.bankName ?? ''),
    accountHolder: String(primary?.accountHolder ?? base.accountHolder ?? ''),
    accountNumber: String(primary?.accountNumber ?? base.accountNumber ?? ''),
    accountType: String(primary?.accountType ?? base.accountType ?? ''),
    idNumber: String(base.idNumber ?? recipientIdNumber ?? primary?.idNumber ?? ''),
    instructions: String(base.instructions ?? ''),
    accounts,
    shifts,
    workingDays,
    blockedDates,
    blockedSlots,
    openingHours,
    slotIntervalMin,
    bufferMin,
    paymentWindowMin,
    brandName,
    homeWelcomeTitle,
    homeWelcomeSubtitle,
    profileDescription,
    healthNotice,
    punctualityPolicy,
    contactInfo,
    adminWhatsappPhone,
    manicuristWhatsappPhone,
    exactAddress,
    arrivalReference,
    mapsUrl,
    salonLat: hasCoords ? lat : null,
    salonLng: hasCoords ? lng : null,
  };
}

function coord(value: unknown, limit: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

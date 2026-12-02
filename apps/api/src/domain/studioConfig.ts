/**
 * Configuración del estudio: valores por defecto y normalización.
 * Movido sin cambios desde el antiguo store en memoria (P3; el store se borró en P7) para que lo usen el repositorio
 * de PostgreSQL y, hasta P7, el store en memoria.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- código heredado, se tipa en una tarea aparte */
import { normalizePhoneE164 } from '../utils/phone.js';
import type { StudioConfigRecord, BankAccountRecord, StudioShiftRecord, BlockedSlotRecord } from '../types/index.js';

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

  const workingDays = normalizeWorkingDays(base.workingDays);
  const blockedDates = normalizeBlockedDates(base.blockedDates);
  const blockedSlots = normalizeBlockedSlots(base.blockedSlots);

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
  };
}

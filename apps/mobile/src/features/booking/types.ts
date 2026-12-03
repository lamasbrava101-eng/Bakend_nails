export type AppointmentStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export type Reminder1hStatus = 'PENDING' | 'SENT' | 'SKIPPED';

export interface AppointmentRecord {
  id: string;
  clientId?: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  serviceId: string;
  serviceName: string;
  length: 'S' | 'M' | 'L' | 'XL';
  effectIds: string[];
  includeRemoval: boolean;
  startAt: string;
  endAt: string;
  durationMin: number;
  priceTotal: number;
  status: AppointmentStatus;
  voucherUrl: string | null;
  voucherUploadedAt: string | null;
  remindedAt: string | null;
  reminder1hSentAt?: string | null;
  reminder1hStatus?: Reminder1hStatus | null;
  workNotes?: string | null;
  attendedShift?: string | null;
  attendedAt?: string | null;
  completedByUserId?: string | null;
  completedByRole?: 'ADMIN' | 'MANICURIST' | null;
  createdAt: string;
  deletedAt: string | null;
  salonLocation?: SalonLocation | null;
}

export interface BankAccountRecord {
  id?: string;
  bankName: string;
  accountType: string;
  accountNumber: string;
  accountHolder: string;
  idNumber?: string;
  email?: string;
  active?: boolean;
}

export interface StudioShiftRecord {
  start: string; // HH:mm
  end: string;   // HH:mm
  label?: string;
  active?: boolean;
}

export interface BlockedSlotRecord {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
}

export interface StudioConfigRecord {
  depositAmount: number;
  recipientIdNumber: string;
  recipientEmail: string;
  // legacy/compat fields
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  accountType: string;
  idNumber: string;
  instructions: string;
  accounts: BankAccountRecord[];
  shifts: StudioShiftRecord[];
  workingDays?: number[]; // 0..6
  blockedDates?: string[];
  blockedSlots?: BlockedSlotRecord[];
  brandName: string;
  homeWelcomeTitle: string;
  homeWelcomeSubtitle: string;
  profileDescription: string;
  healthNotice: string;
  punctualityPolicy: string;
  contactInfo: string;
  adminWhatsappPhone?: string;
  manicuristWhatsappPhone?: string;
  // Ubicación privada (solo staff en gestión; para clientas solo tras depósito validado en cita)
  exactAddress?: string;
  arrivalReference?: string;
  mapsUrl?: string;
}

export interface SalonLocation {
  exactAddress: string;
  arrivalReference: string;
  mapsUrl: string;
}

export interface AvailabilityBlock {
  start: string;
  end: string;
  label: string;
  startAt: string;
  endAt: string;
  available: boolean;
}

export interface AvailabilityResponse {
  dayBlocked: boolean;
  message?: string;
  blocks: AvailabilityBlock[];
}

export interface CreateAppointmentPayload {
  clientId?: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  serviceId: string;
  length: 'S' | 'M' | 'L' | 'XL';
  effectIds: string[];
  includeRemoval: boolean;
  startAt: string;
  voucherUrl?: string;
  voucherData?: string;
}

export interface UploadVoucherPayload {
  voucherUrl?: string;
  voucherData?: string;
}

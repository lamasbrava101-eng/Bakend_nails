export type AppointmentStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

/** Foto del diseño (fase 4.5): URL firmada de corta duración (null si no se pudo firmar). */
export interface DesignPhotoRecord {
  id: string;
  url: string | null;
  createdAt: string;
}

export interface AppointmentItemRecord {
  /** null en citas anteriores al carrito (no admiten fotos). APIs viejas no lo envían. */
  id?: string | null;
  designNote?: string | null;
  /** Fase 4.6: 'AS_PHOTO' | 'WITH_CHANGES' | null. */
  designPreference?: 'AS_PHOTO' | 'WITH_CHANGES' | null;
  designPhotos?: DesignPhotoRecord[];
  serviceId: string;
  serviceName: string;
  area: 'HANDS' | 'FEET';
  length: 'S' | 'M' | 'L' | 'XL' | null;
  effectIds: string[];
  includeRemoval: boolean;
  price: number;
  durationMinMin: number;
  durationMaxMin: number;
}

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
  /** Rango de duración (carrito). Las APIs viejas no lo envían. */
  durationMinMin?: number;
  durationMaxMin?: number;
  /** Hasta cuándo puede subir el comprobante (PENDING_PAYMENT). null en citas antiguas. */
  paymentDeadline?: string | null;
  items?: AppointmentItemRecord[];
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

export interface OpeningHoursRecord {
  day: number; // 0 = domingo … 6 = sábado
  open: string; // HH:mm
  close: string; // HH:mm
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
  openingHours?: OpeningHoursRecord[];
  slotIntervalMin?: number;
  bufferMin?: number;
  paymentWindowMin?: number;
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
  /** Coordenadas del local (solo staff). null = sin configurar. */
  salonLat?: number | null;
  salonLng?: number | null;
}

export interface SalonLocation {
  exactAddress: string;
  arrivalReference: string;
  mapsUrl: string;
  /** Coordenadas para "Cómo llegar" (APIs anteriores no las envían). */
  lat?: number | null;
  lng?: number | null;
}

export interface AvailabilityBlock {
  start: string;
  end: string;
  label: string;
  startAt: string;
  endAt: string;
  available: boolean;
}

export interface AvailabilityStart {
  start: string; // HH:mm
  startAt: string;
  endEarliest: string;
  endLatest: string;
  reservedUntil: string;
}

export interface AvailabilityResponse {
  dayBlocked: boolean;
  message?: string;
  blocks: AvailabilityBlock[];
  /** Solo si se pidió con durationMaxMin (agenda calculada del carrito). */
  starts?: AvailabilityStart[];
  opening?: { open: string; close: string } | null;
  slotIntervalMin?: number;
  bufferMin?: number;
}

export interface CreateCartAppointmentPayload {
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  startAt: string;
  items: { serviceId: string; length?: 'S' | 'M' | 'L' | 'XL'; effectIds: string[]; includeRemoval: boolean }[];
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

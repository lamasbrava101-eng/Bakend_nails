export type Role = 'CLIENT' | 'MANICURIST' | 'ADMIN';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  role: Role;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface TechSheetRecord {
  id: string;
  clientId: string;
  allergies: string | null;
  nailType: string | null;
  preferredTones: string | null;
  photoUrl: string | null;
  updatedAt: string;
}

export type ServiceCategory = 'ACRYLIC' | 'SOFT_GEL' | 'SEMI_PERMANENT' | 'NAIL_ART';
export type EffectType = 'EFFECT' | 'REMOVAL';
export type ServiceArea = 'HANDS' | 'FEET';
export type NailLengthCode = 'S' | 'M' | 'L' | 'XL';

export interface CatalogServiceRecord {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string | null;
  imageUrl: string | null;
  basePrice: number;
  /** Compatibilidad: igual a durationMaxMin. */
  baseDurationMin: number;
  removalPrice: number;
  removalDurationMin: number;
  active: boolean;
  /** Manos o pies: el largo de uña solo aplica a HANDS. */
  area: ServiceArea;
  /** Rango de duración: solo los servicios suman tiempo. */
  durationMinMin: number;
  durationMaxMin: number;
}

export interface CatalogEffectRecord {
  id: string;
  name: string;
  type: EffectType;
  price: number;
  durationMin: number;
  active: boolean;
  imageUrl: string | null;
}

export interface NailLengthRecord {
  id: string;
  code: 'S' | 'M' | 'L' | 'XL';
  label: string;
  priceModifier: number;
  durationModifier: number;
  active: boolean;
}

export type AppointmentStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export type Reminder1hStatus = 'PENDING' | 'SENT' | 'SKIPPED';

/** Un servicio dentro de una cita (carrito). Precio y duración copiados al reservar. */
export interface AppointmentItemRecord {
  serviceId: string;
  serviceName: string;
  area: ServiceArea;
  length: NailLengthCode | null;
  effectIds: string[];
  includeRemoval: boolean;
  price: number;
  durationMinMin: number;
  durationMaxMin: number;
}

/** Foto del diseño (fase 4.5). Interna: la capa HTTP cambia storagePath por una URL firmada. */
export interface AppointmentDesignPhotoRecord {
  id: string;
  storagePath: string;
  createdAt: string;
}

/** Servicio guardado en una cita: id (null en citas anteriores al carrito), nota y fotos del diseño. */
export type DesignPreference = 'AS_PHOTO' | 'WITH_CHANGES';

export interface StoredAppointmentItemRecord extends AppointmentItemRecord {
  id: string | null;
  designNote: string | null;
  /** Fase 4.6: "igual a la foto" o "con cambios"; null si no eligió. */
  designPreference: DesignPreference | null;
  designPhotos: AppointmentDesignPhotoRecord[];
}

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
  /** Rango total de la cita (citas viejas: igual a durationMin). */
  durationMinMin: number;
  durationMaxMin: number;
  /** Límite para subir el comprobante (null en citas anteriores al carrito). */
  paymentDeadline: string | null;
  /** Servicios de la cita; en citas viejas, uno armado con sus columnas. */
  items: StoredAppointmentItemRecord[];
  priceTotal: number;
  status: AppointmentStatus;
  /** En respuestas: URL firmada de corta duración (P5). Nunca se guarda en la BD. */
  voucherUrl: string | null;
  /** Interno: ruta en Storage. La capa HTTP la quita antes de responder. */
  voucherPath?: string | null;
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
}

export interface AppointmentLogRecord {
  id: string;
  appointmentId: string;
  note: string;
  createdAt: string;
}

export interface InventoryItemRecord {
  id: string;
  name: string;
  brand: string | null;
  quantity: number;
  unit: string;
  cost: number;
  purchasedAt: string | null;
  notes: string | null;
  criticalThreshold: number | null;
  createdAt: string;
  deletedAt: string | null;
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
  start: string; // HH:mm (hora local del estudio)
  end: string;   // HH:mm
  label?: string;
  active?: boolean;
}

export interface BlockedSlotRecord {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm (inicio del turno)
}

/** Horario de atención de un día de la semana (hora local del estudio). */
export interface OpeningHoursRecord {
  day: number; // 0=Domingo ... 6=Sábado
  open: string; // HH:mm
  close: string; // HH:mm
}

export interface StudioConfigRecord {
  depositAmount: number;
  recipientIdNumber: string;
  recipientEmail: string;
  // legacy/compat fields (can mirror primary account)
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  accountType: string;
  idNumber: string;
  instructions: string;
  accounts: BankAccountRecord[];
  // Turnos fijos configurables (bloques de horario)
  shifts: StudioShiftRecord[];
  // Días de atención y bloqueos
  workingDays: number[]; // 0..6 (0=Domingo ... 6=Sábado), por defecto Lun-Sáb
  blockedDates: string[]; // YYYY-MM-DD (día completo sin atención)
  blockedSlots: BlockedSlotRecord[]; // bloqueos puntuales por fecha y turno
  // Agenda por horario de atención (carrito)
  openingHours: OpeningHoursRecord[]; // días ausentes = cerrado; workingDays se mantiene sincronizado
  slotIntervalMin: number; // 15 | 30 | 60: cada cuánto se ofrece una hora de inicio
  bufferMin: number; // limpieza entre clientas
  paymentWindowMin: number; // 10 | 15 | 30: plazo para subir el comprobante
  // Textos/mensajes personalizables de la app
  brandName: string;
  homeWelcomeTitle: string;
  homeWelcomeSubtitle: string;
  profileDescription: string;
  healthNotice: string;
  punctualityPolicy: string;
  contactInfo: string;
  // WhatsApp del estudio (recordatorios)
  adminWhatsappPhone: string;
  manicuristWhatsappPhone: string;
  // Ubicación privada del salón (solo revelada tras depósito validado / staff autorizado)
  exactAddress: string;
  arrivalReference: string;
  mapsUrl: string;
  salonLat: number | null; // coordenadas del local (enlace "Cómo llegar"); null = sin configurar
  salonLng: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
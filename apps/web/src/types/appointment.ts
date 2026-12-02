export type AppointmentStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface AppointmentRecord {
  id: string;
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
  /** URL firmada de corta duración (P5); caduca en minutos, no se guarda. */
  voucherUrl: string | null;
  /** Token de reserva: solo viene en la respuesta de POST /appointments (P5). */
  accessToken?: string;
  voucherUploadedAt: string | null;
  remindedAt: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface AppointmentLogRecord {
  id: string;
  appointmentId: string;
  note: string;
  createdAt: string;
}

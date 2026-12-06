import { z } from 'zod';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, 'Formato HH:mm');

const bankAccountSchema = z
  .object({
    id: z.string().min(1).optional(),
    bankName: z.string().min(1),
    accountType: z.string().min(1),
    accountNumber: z.string().min(1),
    accountHolder: z.string().min(1),
    idNumber: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    active: z.boolean().optional(),
  })
  .strict();

const shiftSchema = z
  .object({
    start: hhmm,
    end: hhmm,
    label: z.string().optional(),
    active: z.boolean().optional(),
  })
  .strict();

const hhmmStrict = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:mm)');
const toMinutes =(hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const openingHoursSchema = z
  .object({
    day: z.coerce.number().int().min(0).max(6),
    open: hhmmStrict,
    close: hhmmStrict,
  })
  .strict()
  .refine((h) => toMinutes(h.open) < toMinutes(h.close), { message: 'La apertura debe ser antes del cierre' });

const blockedSlotSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: hhmm,
  })
  .strict();

export const studioConfigSchema = z
  .object({
    depositAmount: z.coerce.number().positive().optional(),
    recipientIdNumber: z.string().optional(),
    recipientEmail: z.string().email().optional().or(z.literal('')),
    // legacy/compat fields
    bankName: z.string().optional(),
    accountHolder: z.string().optional(),
    accountNumber: z.string().optional(),
    accountType: z.string().optional(),
    idNumber: z.string().optional(),
    instructions: z.string().optional(),
    accounts: z.array(bankAccountSchema).optional(),
    // turnos fijos configurables
    shifts: z.array(shiftSchema).optional(),
    // días de atención y bloqueos
    workingDays: z.array(z.coerce.number().int().min(0).max(6)).optional(),
    blockedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    blockedSlots: z.array(blockedSlotSchema).optional(),
    // horario de atención (carrito): días ausentes = cerrado
    openingHours: z
      .array(openingHoursSchema)
      .max(7)
      .refine((list) => new Set(list.map((h) => h.day)).size === list.length, { message: 'Cada día solo puede aparecer una vez' })
      .optional(),
    slotIntervalMin: z.coerce.number().int().refine((n) => [15, 30, 60].includes(n), { message: 'Intervalo: 15, 30 o 60 minutos' }).optional(),
    bufferMin: z.coerce.number().int().min(0).max(120).optional(),
    paymentWindowMin: z.coerce.number().int().refine((n) => [10, 15, 30].includes(n), { message: 'Tiempo para pagar: 10, 15 o 30 minutos' }).optional(),
    // textos/mensajes personalizables
    brandName: z.string().optional(),
    homeWelcomeTitle: z.string().optional(),
    homeWelcomeSubtitle: z.string().optional(),
    profileDescription: z.string().optional(),
    healthNotice: z.string().optional(),
    punctualityPolicy: z.string().optional(),
    contactInfo: z.string().optional(),
    // WhatsApp del estudio (recordatorios)
    adminWhatsappPhone: z.string().optional(),
    manicuristWhatsappPhone: z.string().optional(),
    // ubicación privada del salón (solo gestión/staff y tras depósito validado en cita)
    exactAddress: z.string().optional(),
    arrivalReference: z.string().optional(),
    mapsUrl: z.string().url().optional().or(z.literal('')),
    // coordenadas del local: van juntas (las dos con valor o las dos en null para borrarlas)
    salonLat: z.number().min(-90).max(90).nullable().optional(),
    salonLng: z.number().min(-180).max(180).nullable().optional(),
  })
  .strict()
  .refine((c) => (c.salonLat === undefined) === (c.salonLng === undefined) && (c.salonLat === null) === (c.salonLng === null), {
    message: 'Envía latitud y longitud juntas',
    path: ['salonLat'],
  });

export type StudioConfigInput = z.infer<typeof studioConfigSchema>;
import { z } from 'zod';
import { cartItemsSchema, lengthCodeEnum } from './catalog.validators.js';

const bookingCommon = {
  clientId: z.string().min(1).optional(),
  clientName: z.string().min(1),
  clientPhone: z.string().min(1),
  clientEmail: z.string().email(),
  startAt: z.string().min(1),
  voucherUrl: z.string().min(1).optional(),
  voucherData: z.string().min(1).optional(),
};

/** Formato de un solo servicio y turno fijo (M2: web y app anteriores). */
export const singleAppointmentSchema = z
  .object({
    ...bookingCommon,
    serviceId: z.string().min(1),
    length: lengthCodeEnum,
    effectIds: z.array(z.string().min(1)).default([]),
    includeRemoval: z.boolean().default(false),
  })
  .strict();

/** Carrito: 1 a 3 servicios, hora de inicio libre dentro del horario de atención. */
export const cartAppointmentSchema = z.object({ ...bookingCommon, items: cartItemsSchema }).strict();

export const createAppointmentSchema = z.union([singleAppointmentSchema, cartAppointmentSchema]);

export const voucherSchema = z
  .object({
    voucherUrl: z.string().min(1).optional(),
    voucherData: z.string().min(1).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.voucherUrl || d.voucherData), {
    message: 'voucherUrl or voucherData is required',
  });

/**
 * Nota del diseño para la manicurista (fase 4.5): hasta 300 caracteres; vacía o null la borra.
 * Fase 4.6: también la preferencia (AS_PHOTO | WITH_CHANGES | null). Se manda al menos uno; lo que no viene no cambia.
 */
export const designNoteSchema = z
  .object({
    designNote: z.string().trim().max(300, 'La nota admite hasta 300 caracteres.').nullable().optional(),
    designPreference: z.enum(['AS_PHOTO', 'WITH_CHANGES']).nullable().optional(),
  })
  .strict()
  .refine((d) => d.designNote !== undefined || d.designPreference !== undefined, {
    message: 'Envía designNote o designPreference.',
  });

export const cancelAppointmentSchema = z
  .object({
    reason: z.string().min(1).optional(),
  })
  .strict();

export const appointmentLogSchema = z
  .object({
    note: z.string().min(1),
  })
  .strict();

export const completeAppointmentSchema = z
  .object({
    workNotes: z.string().trim().min(1).max(2000).optional(),
    attendedShift: z.string().trim().min(1).max(100).optional(),
    attendedAt: z.string().min(1).optional(),
  })
  .strict();

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type SingleAppointmentInput = z.infer<typeof singleAppointmentSchema>;
export type CartAppointmentInput = z.infer<typeof cartAppointmentSchema>;
export type VoucherInput = z.infer<typeof voucherSchema>;
export type CancelAppointmentInput = z.infer<typeof cancelAppointmentSchema>;
export type AppointmentLogInput = z.infer<typeof appointmentLogSchema>;
export type CompleteAppointmentInput = z.infer<typeof completeAppointmentSchema>;
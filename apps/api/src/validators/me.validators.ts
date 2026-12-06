import { z } from 'zod';

export const updateMeSchema = z
  .object({
    firstName: z.string().min(1).optional(),
    lastName: z.string().min(1).optional(),
    phone: z.string().min(1).optional(),
  })
  .strict();

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
/** Fase 4.7: Expo push token del teléfono ("ExponentPushToken[...]" o "ExpoPushToken[...]"). */
const expoPushToken = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/, 'Token de notificaciones inválido.');

export const registerPushTokenSchema = z
  .object({
    token: expoPushToken,
    platform: z.enum(['ios', 'android']),
  })
  .strict();

export const removePushTokenSchema = z.object({ token: expoPushToken }).strict();

/** Marcar como vistos los avisos de una cita (al abrirla). */
export const notificationsSeenSchema = z.object({ appointmentId: z.string().min(1) }).strict();

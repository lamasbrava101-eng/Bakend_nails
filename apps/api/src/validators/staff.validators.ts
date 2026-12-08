import { z } from 'zod';

/**
 * POST /admin/staff: la Administradora crea la cuenta de una manicurista.
 * La contraseña es temporal: la manicurista puede cambiarla con "¿Olvidaste tu contraseña?".
 * El rol NO viene en el cuerpo (.strict() lo rechaza): siempre es MANICURIST.
 */
export const createStaffSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Escribe el nombre').max(60, 'Máximo 60 caracteres'),
    lastName: z.string().trim().max(60, 'Máximo 60 caracteres').optional(),
    email: z.string().trim().email('Correo inválido').max(254),
    phone: z
      .string()
      .trim()
      .min(7, 'Escribe un teléfono válido')
      .max(20, 'Escribe un teléfono válido')
      .regex(/^\+?[\d\s()-]+$/, 'Escribe un teléfono válido'),
    // Mismo mínimo que el registro; 72 es el máximo que bcrypt toma en cuenta
    password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72, 'Máximo 72 caracteres'),
  })
  .strict();

export type CreateStaffInput = z.infer<typeof createStaffSchema>;

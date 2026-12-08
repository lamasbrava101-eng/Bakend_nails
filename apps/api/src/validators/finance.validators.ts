import { z } from 'zod';
import { isRealDate } from '../services/report.service.js';

export const EXPENSE_CATEGORIES = ['PURCHASE', 'INVESTMENT', 'FIXED', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Monto en USD: mayor que 0, máximo 2 decimales y dentro de Decimal(10,2). */
const amount = z
  .number({ invalid_type_error: 'El monto debe ser un número' })
  .positive('El monto debe ser mayor que 0')
  .max(99_999_999.99, 'Monto demasiado grande')
  .refine((n) => /^\d+(\.\d{1,2})?$/.test(String(n)), 'El monto admite como máximo 2 decimales');

/** Día del estudio (YYYY-MM-DD) que exista en el calendario. */
const date = z.string().refine(isRealDate, 'Usa una fecha real con formato YYYY-MM-DD');
const note = z.string().trim().max(300, 'La nota admite 300 caracteres');
const clientName = z.string().trim().max(120, 'El nombre admite 120 caracteres');
/** Egresos: qué se compró o en qué se invirtió (obligatorio en los nuevos). */
const itemName = z.string().trim().min(1, 'Escribe qué compraste o en qué invertiste').max(120, 'Máximo 120 caracteres');
const quantity = z
  .number({ invalid_type_error: 'La cantidad debe ser un número' })
  .int('La cantidad debe ser un número entero')
  .min(1, 'La cantidad debe ser mayor que 0')
  .max(100_000, 'Cantidad demasiado grande');
const storeName = z.string().trim().max(120, 'Máximo 120 caracteres');

export const createFinanceEntrySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('WALK_IN'),
      amount,
      date,
      clientName: clientName.optional(),
      serviceId: z.string().uuid('Servicio inválido').optional(),
      note: note.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('EXPENSE'),
      amount,
      date,
      category: z.enum(EXPENSE_CATEGORIES),
      itemName,
      quantity: quantity.optional(),
      storeName: storeName.optional(),
      note: note.optional(),
    })
    .strict(),
]);
export type CreateFinanceEntryInput = z.infer<typeof createFinanceEntrySchema>;

/**
 * Edición parcial: lo que no viene no cambia; null borra los campos opcionales.
 * `kind` no se cambia. Que `category` sea solo de egresos y `clientName`/`serviceId` solo de
 * clientas sin cita lo valida el servicio, que conoce el registro.
 */
export const updateFinanceEntrySchema = z
  .object({
    amount: amount.optional(),
    date: date.optional(),
    category: z.enum(EXPENSE_CATEGORIES).optional(),
    clientName: clientName.nullable().optional(),
    serviceId: z.string().uuid('Servicio inválido').nullable().optional(),
    // Solo egresos. itemName no se puede borrar (null); cantidad y lugar sí.
    itemName: itemName.optional(),
    quantity: quantity.nullable().optional(),
    storeName: storeName.nullable().optional(),
    note: note.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Envía al menos un campo para actualizar');
export type UpdateFinanceEntryInput = z.infer<typeof updateFinanceEntrySchema>;

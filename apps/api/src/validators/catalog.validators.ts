import { z } from 'zod';

export const serviceCategoryEnum = z.enum(['ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART']);
export const effectTypeEnum = z.enum(['EFFECT', 'REMOVAL']);
export const lengthCodeEnum = z.enum(['S', 'M', 'L', 'XL']);

export const serviceAreaEnum = z.enum(['HANDS', 'FEET']);

const serviceBase = {
  name: z.string().min(1),
  category: serviceCategoryEnum,
  description: z.string().min(1).nullable().optional(),
  imageUrl: z.string().min(1).nullable().optional(),
  basePrice: z.number().nonnegative(),
  /** Compatibilidad: clientes viejos mandan solo esta duración (= mínimo = máximo). */
  baseDurationMin: z.number().int().positive(),
  removalPrice: z.number().nonnegative().optional(),
  removalDurationMin: z.number().int().nonnegative().optional(),
  active: z.boolean().optional(),
  area: serviceAreaEnum.optional(),
  durationMinMin: z.number().int().positive().optional(),
  durationMaxMin: z.number().int().positive().optional(),
};

const durationRangeOk = (s: { durationMinMin?: number; durationMaxMin?: number }) =>
  s.durationMinMin === undefined || s.durationMaxMin === undefined || s.durationMinMin <= s.durationMaxMin;
const durationRangeIssue = { message: 'La duración mínima no puede ser mayor que la máxima', path: ['durationMinMin'] };

/** Alta: basta `baseDurationMin` (cliente viejo) o el rango `durationMinMin`/`durationMaxMin`. */
export const createServiceSchema = z
  .object({ ...serviceBase, baseDurationMin: serviceBase.baseDurationMin.optional() })
  .strict()
  .refine((s) => s.baseDurationMin !== undefined || s.durationMaxMin !== undefined, {
    message: 'Indica la duración del servicio',
    path: ['durationMaxMin'],
  })
  .refine(durationRangeOk, durationRangeIssue);
export const updateServiceSchema = z.object(serviceBase).partial().strict().refine(durationRangeOk, durationRangeIssue);

const effectBase = {
  name: z.string().min(1),
  type: effectTypeEnum,
  price: z.number().nonnegative(),
  durationMin: z.number().int().nonnegative(),
  active: z.boolean().optional(),
  imageUrl: z.string().min(1).nullable().optional(),
};

export const createEffectSchema = z.object(effectBase).strict();
export const updateEffectSchema = z.object(effectBase).partial().strict();

const lengthBase = {
  code: lengthCodeEnum,
  label: z.string().min(1),
  priceModifier: z.number(),
  durationModifier: z.number().int(),
  active: z.boolean().optional(),
};

export const createLengthSchema = z.object(lengthBase).strict();
export const updateLengthSchema = z.object(lengthBase).partial().strict();

/** Un servicio del carrito. El largo es obligatorio solo en servicios de manos (lo valida el servicio). */
export const cartItemSchema = z
  .object({
    serviceId: z.string().min(1),
    length: lengthCodeEnum.optional(),
    effectIds: z.array(z.string().min(1)).max(20).default([]),
    includeRemoval: z.boolean().default(false),
  })
  .strict();

export const MAX_CART_ITEMS = 3;
export const cartItemsSchema = z
  .array(cartItemSchema)
  .min(1, 'Agrega al menos un servicio')
  .max(MAX_CART_ITEMS, `Puedes reservar hasta ${MAX_CART_ITEMS} servicios por cita`);

/** Formato de un solo servicio (M1, se mantiene). */
export const singleQuoteSchema = z
  .object({
    serviceId: z.string().min(1),
    length: lengthCodeEnum,
    effectIds: z.array(z.string().min(1)).default([]),
    includeRemoval: z.boolean().default(false),
  })
  .strict();

/** Carrito: `{ items: [...] }` (1 a 3 servicios). */
export const cartQuoteSchema = z.object({ items: cartItemsSchema }).strict();

export const quoteSchema = z.union([singleQuoteSchema, cartQuoteSchema]);

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type CreateEffectInput = z.infer<typeof createEffectSchema>;
export type UpdateEffectInput = z.infer<typeof updateEffectSchema>;
export type CreateLengthInput = z.infer<typeof createLengthSchema>;
export type UpdateLengthInput = z.infer<typeof updateLengthSchema>;
export type QuoteInput = z.infer<typeof quoteSchema>;
export type SingleQuoteInput = z.infer<typeof singleQuoteSchema>;
export type CartItemInput = z.infer<typeof cartItemSchema>;
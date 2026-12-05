/**
 * Semillas idempotentes en PostgreSQL. Se ejecutan al arrancar la API, con `npm run db:seed`
 * y en cada reinicio de datos de las pruebas. Solo crean lo que falta: nunca sobrescriben
 * contraseñas ni datos editados por la administradora.
 *
 * Contraseñas de las usuarias semilla:
 *  - Producción (NODE_ENV=production): SOLO desde SEED_ADMIN_PASSWORD, SEED_MANICURIST_PASSWORD,
 *    SEED_CLIENT_PASSWORD. Si una falta, esa usuaria no se crea (nunca claves por defecto en producción).
 *  - Desarrollo y pruebas: si no hay variable, se usa la clave de desarrollo histórica.
 */
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { getPrisma } from './prisma.js';
import { studioConfigRepo } from '../repositories/studioConfig.repo.js';
import type { Role, StudioConfigRecord } from '../types/index.js';

interface SeedUser {
  email: string;
  role: Role;
  firstName: string;
  passwordEnv: string;
  devPassword: string;
}

export const SEED_USERS: readonly SeedUser[] = [
  { email: 'admin@nailstudio.com', role: 'ADMIN', firstName: 'Administradora', passwordEnv: 'SEED_ADMIN_PASSWORD', devPassword: 'Admin1234' },
  { email: 'manicurist@nailstudio.com', role: 'MANICURIST', firstName: 'Manicurista', passwordEnv: 'SEED_MANICURIST_PASSWORD', devPassword: 'Manicura1234' },
  { email: 'clienta@nailstudio.com', role: 'CLIENT', firstName: 'Clienta', passwordEnv: 'SEED_CLIENT_PASSWORD', devPassword: 'Clienta1234' },
];

function seedPassword(u: SeedUser): string | null {
  const fromEnv = process.env[u.passwordEnv];
  if (fromEnv) return fromEnv;
  return env.nodeEnv === 'production' ? null : u.devPassword;
}

// bcrypt es lento a propósito; en pruebas se re-siembra antes de cada caso, así que se memoriza el hash.
const hashCache = new Map<string, string>();
async function hashOnce(password: string): Promise<string> {
  const cached = hashCache.get(password);
  if (cached) return cached;
  const hash = await bcrypt.hash(password, env.bcryptRounds);
  hashCache.set(password, hash);
  return hash;
}

/** Crea las usuarias semilla que falten (con su ficha técnica). Devuelve cuántas creó. */
export async function seedUsers(): Promise<number> {
  const db = getPrisma();
  let created = 0;
  for (const u of SEED_USERS) {
    const password = seedPassword(u);
    if (!password) continue;
    const exists = await db.user.findUnique({ where: { email: u.email }, select: { id: true } });
    if (exists) continue;
    await db.user.create({
      data: {
        email: u.email,
        role: u.role,
        firstName: u.firstName,
        passwordHash: await hashOnce(password),
        techSheet: { create: {} },
      },
    });
    created += 1;
  }
  return created;
}

// ───────────────────────── Catálogo (copiado del store en memoria) ─────────────────────────

const UNSPLASH = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=80`;
const NAIL_A = 'photo-1604654894610-df63bc536371';
const NAIL_B = 'photo-1519014816548-bf5fe059798b';

const SEED_SERVICES = [
  { name: 'Manicura Clásica', category: 'SEMI_PERMANENT', description: 'Limpieza, limado y esmalte tradicional.', imageUrl: UNSPLASH(NAIL_A), basePrice: 8, baseDurationMin: 30, removalPrice: 3, removalDurationMin: 15 },
  { name: 'Manicura Semipermanente', category: 'SEMI_PERMANENT', description: 'Esmalte semipermanente de larga duración.', imageUrl: UNSPLASH(NAIL_B), basePrice: 12, baseDurationMin: 45, removalPrice: 3, removalDurationMin: 15 },
  { name: 'Acrílicas Naturales', category: 'ACRYLIC', description: 'Extensiones acrílicas con acabado natural.', imageUrl: UNSPLASH(NAIL_A), basePrice: 20, baseDurationMin: 90, removalPrice: 5, removalDurationMin: 30 },
  { name: 'Acrílicas con Diseño', category: 'ACRYLIC', description: 'Acrílicas con arte y decoración.', imageUrl: UNSPLASH(NAIL_B), basePrice: 25, baseDurationMin: 120, removalPrice: 5, removalDurationMin: 30 },
  { name: 'Soft Gel Corto', category: 'SOFT_GEL', description: 'Soft gel de duración media, acabado suave.', imageUrl: UNSPLASH(NAIL_A), basePrice: 15, baseDurationMin: 60, removalPrice: 4, removalDurationMin: 20 },
  { name: 'Soft Gel Largo', category: 'SOFT_GEL', description: 'Soft gel para uñas largas.', imageUrl: UNSPLASH(NAIL_B), basePrice: 18, baseDurationMin: 75, removalPrice: 4, removalDurationMin: 20 },
  { name: 'Nail Art Minimalista', category: 'NAIL_ART', description: 'Diseños minimalistas a mano alzada.', imageUrl: UNSPLASH(NAIL_A), basePrice: 10, baseDurationMin: 40, removalPrice: 3, removalDurationMin: 15 },
  { name: 'Nail Art Premium', category: 'NAIL_ART', description: 'Arte detallado con piedras y efectos.', imageUrl: UNSPLASH(NAIL_B), basePrice: 22, baseDurationMin: 90, removalPrice: 3, removalDurationMin: 15 },
  // Carrito: servicio de pies (no lleva largo de uña). Solo se siembra en una base vacía (desarrollo y pruebas).
  { name: 'Pedicure', category: 'SEMI_PERMANENT', description: 'Limpieza, cuidado de cutícula y esmaltado de pies.', imageUrl: UNSPLASH(NAIL_A), basePrice: 15, baseDurationMin: 70, durationMinMin: 60, durationMaxMin: 70, area: 'FEET', removalPrice: 0, removalDurationMin: 0 },
] as const;

const SEED_EFFECTS = [
  { name: 'Efecto Mate', type: 'EFFECT', price: 3, durationMin: 10, imageUrl: UNSPLASH(NAIL_A) },
  { name: 'Efecto Glossy', type: 'EFFECT', price: 2, durationMin: 5, imageUrl: UNSPLASH(NAIL_B) },
  { name: 'Cromo / Mirror', type: 'EFFECT', price: 5, durationMin: 15, imageUrl: UNSPLASH(NAIL_A) },
  { name: 'Piedras y Stickers', type: 'EFFECT', price: 4, durationMin: 15, imageUrl: UNSPLASH(NAIL_B) },
  { name: 'Baby Boomer', type: 'EFFECT', price: 6, durationMin: 20, imageUrl: UNSPLASH(NAIL_A) },
  { name: 'Retiro de esmalte previo', type: 'REMOVAL', price: 3, durationMin: 15, imageUrl: UNSPLASH(NAIL_B) },
] as const;

const SEED_LENGTHS = [
  { code: 'S', label: 'Corto', priceModifier: 0, durationModifier: 0 },
  { code: 'M', label: 'Mediano', priceModifier: 2, durationModifier: 10 },
  { code: 'L', label: 'Largo', priceModifier: 4, durationModifier: 20 },
  { code: 'XL', label: 'Extra Largo', priceModifier: 6, durationModifier: 30 },
] as const;

/**
 * Siembra cada tabla del catálogo SOLO si está completamente vacía (primer arranque).
 * Así, lo que la administradora borre o edite no "resucita" al reiniciar la API.
 * Se inserta en orden (uno a uno) para que sort_order respete el orden del catálogo.
 */
export async function seedCatalog(): Promise<{ services: number; effects: number; lengths: number }> {
  const db = getPrisma();
  const out = { services: 0, effects: 0, lengths: 0 };
  if ((await db.catalogService.count()) === 0) {
    for (const s of SEED_SERVICES) {
      // Rango de duración: los servicios sembrados empiezan con mínimo = máximo = su duración base
      const { durationMinMin, durationMaxMin, area, ...rest } = s as typeof s & {
        durationMinMin?: number;
        durationMaxMin?: number;
        area?: 'HANDS' | 'FEET';
      };
      await db.catalogService.create({
        data: {
          ...rest,
          area: area ?? 'HANDS',
          durationMinMin: durationMinMin ?? s.baseDurationMin,
          durationMaxMin: durationMaxMin ?? s.baseDurationMin,
        },
      });
    }
    out.services = SEED_SERVICES.length;
  }
  if ((await db.catalogEffect.count()) === 0) {
    for (const e of SEED_EFFECTS) await db.catalogEffect.create({ data: { ...e } });
    out.effects = SEED_EFFECTS.length;
  }
  if ((await db.nailLength.count()) === 0) {
    for (const l of SEED_LENGTHS) await db.nailLength.create({ data: { ...l } });
    out.lengths = SEED_LENGTHS.length;
  }
  return out;
}

// ───────────────────────── Configuración del estudio ─────────────────────────

const DEMO_BANK = {
  recipientIdNumber: '1234567890',
  recipientEmail: 'studio@nailstudio.com',
  bankName: 'Banco Pichincha',
  accountHolder: 'NailStudio',
  accountNumber: '1234567890',
  accountType: 'Ahorros',
  idNumber: '1234567890',
  accounts: [
    {
      bankName: 'Banco Pichincha',
      accountType: 'Ahorros',
      accountNumber: '1234567890',
      accountHolder: 'NailStudio',
      idNumber: '1234567890',
      email: 'studio@nailstudio.com',
      active: true,
    },
  ],
};

export const SEED_STUDIO_CONFIG: Partial<StudioConfigRecord> = {
  depositAmount: 5,
  instructions: 'Transfiere el depósito indicado y sube tu comprobante para validar tu reserva.',
  shifts: [
    { start: '08:00', end: '11:00', label: '08:00 - 11:00', active: true },
    { start: '11:00', end: '14:00', label: '11:00 - 14:00', active: true },
    { start: '14:00', end: '17:00', label: '14:00 - 17:00', active: true },
    { start: '17:00', end: '20:00', label: '17:00 - 20:00', active: true },
  ],
  workingDays: [1, 2, 3, 4, 5, 6],
  blockedDates: [],
  blockedSlots: [],
  brandName: 'Nb_nails',
  homeWelcomeTitle: 'Bienvenida a tu espacio',
  homeWelcomeSubtitle: 'Desde aquí podrás explorar el catálogo, cotizar tu servicio y reservar tu cita con total comodidad.',
  profileDescription: 'Gestiona tu información personal y cuida tu bienestar en cada cita.',
  healthNotice:
    'Por tu seguridad y bienestar, indícanos si presentas alergias (por ejemplo: a productos, monómero, acetona, látex, etc.).',
  punctualityPolicy: 'Si llegas más de 10 minutos atrasada a tu cita, perderás tu turno y el depósito no es reembolsable.',
  contactInfo: 'Calceta, Manabí · Contáctanos por redes o WhatsApp para más información.',
  adminWhatsappPhone: '',
  manicuristWhatsappPhone: '',
  exactAddress: '',
  arrivalReference: '',
  mapsUrl: '',
};

/**
 * Crea la fila de configuración si no existe.
 * Producción: SIN la cuenta bancaria de demostración (una clienta podría transferir a una cuenta ficticia);
 * la administradora registra las cuentas reales desde la app.
 */
export async function seedStudioConfig(): Promise<boolean> {
  const initial = env.nodeEnv === 'production' ? SEED_STUDIO_CONFIG : { ...SEED_STUDIO_CONFIG, ...DEMO_BANK };
  return studioConfigRepo.createIfMissing(initial);
}

/** Punto único de siembra. */
export async function seedAll(): Promise<{ users: number; services: number; effects: number; lengths: number; studioConfig: boolean }> {
  const users = await seedUsers();
  const catalog = await seedCatalog();
  const studioConfig = await seedStudioConfig();
  return { users, ...catalog, studioConfig };
}

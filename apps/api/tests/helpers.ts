/**
 * Utilidades compartidas por las pruebas de contrato (red de seguridad del Módulo 5, paso P0).
 *
 * Regla: las pruebas de contrato solo hablan HTTP con la API y usan las usuarias sembradas.
 * Nunca tocan `store` directamente, para seguir siendo válidas cuando la persistencia
 * pase a Prisma + PostgreSQL. El único punto que cambia en la migración es `resetData()`.
 */
import request from 'supertest';
import { createApp } from '../src/app.js';
import { getPrisma } from '../src/db/prisma.js';
import { seedAll } from '../src/db/seed.js';
import { LocalVoucherStorage, setDesignStorage, setVoucherStorage } from '../src/storage/voucherStorage.js';
import { setPushFetch } from '../src/notifications/expoPush.js';
import { toStudyDate } from '../src/utils/time.js';

export const app = createApp();
export const API = '/api/v1';

/** Usuarias sembradas por defecto (M3: roles diferenciados). */
export const SEED = {
  admin: { email: 'admin@nailstudio.com', password: 'Admin1234' },
  manicurist: { email: 'manicurist@nailstudio.com', password: 'Manicura1234' },
  client: { email: 'clienta@nailstudio.com', password: 'Clienta1234' },
} as const;

/** Imagen ficticia: el OCR se simula en las pruebas, nunca se procesa una foto real. */
export const FAKE_VOUCHER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * Deja los datos en el estado sembrado:
 *  - PostgreSQL (nailstudio_test): TRUNCATE de todas las tablas + semillas.
 *  - Comprobantes: un LocalVoucherStorage en memoria nuevo (nunca Supabase real).
 */
export async function resetData(): Promise<void> {
  const db = getPrisma();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (!name.endsWith('_test')) {
    throw new Error(`resetData se negó a vaciar "${name}": solo se permiten bases *_test.`);
  }
  // Lista de tablas leída del catálogo de Postgres (sin concatenar entrada externa); incluye tablas futuras.
  await db.$executeRaw`
    DO $$
    DECLARE tables text;
    BEGIN
      SELECT string_agg(format('%I.%I', schemaname, tablename), ', ')
        INTO tables
        FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
      IF tables IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE ' || tables || ' RESTART IDENTITY CASCADE';
      END IF;
    END $$;`;
  await seedAll();
  // Comprobantes en memoria, vacíos en cada prueba (nunca Supabase real)
  setVoucherStorage(new LocalVoucherStorage());
  setDesignStorage(new LocalVoucherStorage());
  // Push: nunca a la red en pruebas (cada prueba que lo necesite inyecta su fetch falso)
  setPushFetch(null);
}

export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export interface Session {
  token: string;
  user: { id: string; email: string; role: string };
}

export async function login(email: string, password: string): Promise<Session> {
  const res = await request(app).post(`${API}/auth/login`).send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login ${email} falló: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { token: res.body.data.accessToken, user: res.body.data.user };
}

export const loginAdmin = () => login(SEED.admin.email, SEED.admin.password);
export const loginManicurist = () => login(SEED.manicurist.email, SEED.manicurist.password);

export async function registerClient(email: string, extra: Record<string, string> = {}): Promise<Session> {
  const password = 'password123';
  const reg = await request(app).post(`${API}/auth/register`).send({ email, password, ...extra });
  if (reg.status !== 201) {
    throw new Error(`register ${email} falló: ${reg.status} ${JSON.stringify(reg.body)}`);
  }
  return login(email, password);
}

function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00.000Z`).getUTCDay();
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Fecha YYYY-MM-DD (zona del estudio) dentro de `daysAhead` días, saltando domingos (no laborable). */
export function futureWorkingDate(daysAhead = 3): string {
  let date = toStudyDate(new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000));
  while (weekdayOf(date) === 0) date = addDays(date, 1);
  return date;
}

export interface AvailabilityBlock {
  start: string;
  end: string;
  label: string;
  startAt: string;
  endAt: string;
  available: boolean;
}

export async function availability(date: string): Promise<{ dayBlocked: boolean; message?: string; blocks: AvailabilityBlock[] }> {
  const res = await request(app).get(`${API}/availability`).query({ date });
  if (res.status !== 200) throw new Error(`availability falló: ${res.status}`);
  return res.body.data;
}

export interface CatalogFixture {
  serviceId: string;
  effectIds: string[];
}

/** Primer servicio activo y un efecto (tipo EFFECT) del catálogo sembrado. */
export async function catalogFixture(): Promise<CatalogFixture> {
  const services = await request(app).get(`${API}/catalog/services`);
  const effects = await request(app).get(`${API}/catalog/effects`);
  const effect = (effects.body.data as Array<{ id: string; type: string }>).find((e) => e.type === 'EFFECT');
  return {
    serviceId: services.body.data[0].id,
    effectIds: effect ? [effect.id] : [],
  };
}

export function bookingBody(startAt: string, fixture: CatalogFixture, extra: Record<string, unknown> = {}) {
  return {
    clientName: 'Clienta Prueba',
    clientPhone: '0991234567',
    clientEmail: 'clienta.prueba@test.com',
    serviceId: fixture.serviceId,
    length: 'M',
    effectIds: fixture.effectIds,
    includeRemoval: false,
    startAt,
    ...extra,
  };
}

/**
 * Reserva el primer turno libre de `date` (como lo hace la app: con comprobante adjunto).
 * `as`: sesión con la que reserva (P5: mandar `clientId` exige la sesión de esa clienta, como hace la app móvil).
 */
export async function book(date: string, extra: Record<string, unknown> = {}, as?: Session) {
  const fixture = await catalogFixture();
  const day = await availability(date);
  const block = day.blocks.find((b) => b.available);
  if (!block) throw new Error(`sin turnos libres el ${date}`);
  const res = await request(app)
    .post(`${API}/appointments`)
    .set(as ? bearer(as.token) : {})
    .send(bookingBody(block.startAt, fixture, { voucherData: FAKE_VOUCHER, ...extra }));
  return { res, block, fixture };
}

/** Forma del objeto cita en las respuestas de /api/v1 (contrato que la migración no debe romper). */
export function expectAppointmentShape(a: Record<string, unknown>, expect: typeof import('vitest').expect): void {
  expect(a).toEqual(
    expect.objectContaining({
      id: expect.any(String),
      clientName: expect.any(String),
      clientPhone: expect.any(String),
      clientEmail: expect.any(String),
      serviceId: expect.any(String),
      serviceName: expect.any(String),
      length: expect.stringMatching(/^(S|M|L|XL)$/),
      effectIds: expect.any(Array),
      includeRemoval: expect.any(Boolean),
      startAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      endAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      durationMin: expect.any(Number),
      priceTotal: expect.any(Number), // dinero como número en JSON, aunque en BD sea Decimal(10,2)
      status: expect.stringMatching(/^(PENDING_PAYMENT|CONFIRMED|COMPLETED|CANCELLED|EXPIRED)$/),
      createdAt: expect.any(String),
    }),
  );
  expect(a).toHaveProperty('voucherUrl');
  expect(a).toHaveProperty('voucherUploadedAt');
}

/**
 * P5 (RN-01): header con el token de reserva que devuelve POST /appointments.
 * Es lo que guarda la app para que una clienta sin sesión vea su cita y suba su comprobante.
 */
export function withToken(created: { body: { data: { accessToken?: string } } }): Record<string, string> {
  const token = created.body.data.accessToken;
  if (!token) throw new Error('la reserva no devolvió accessToken');
  return { 'X-Appointment-Token': token };
}

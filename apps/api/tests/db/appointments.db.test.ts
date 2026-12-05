/**
 * P4 — Citas, bitácora e inventario sobre PostgreSQL.
 * RN-04 en la base (EXCLUDE), expiración con un solo UPDATE, cambios de estado atómicos
 * y recordatorios idempotentes entre ejecuciones/instancias.
 *
 * Las carreras se prueban llamando al servicio/repositorio en paralelo: por HTTP casi no se reproducen.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  bearer,
  FAKE_VOUCHER,
  book,
  futureWorkingDate,
  loginAdmin,
  resetData,
} from '../helpers.js';
import { randomUUID } from 'node:crypto';
import { getPrisma } from '../../src/db/prisma.js';
import { appointmentService, expirePendingAppointments } from '../../src/services/appointment.service.js';
import { appointmentRepo } from '../../src/repositories/appointment.repo.js';
import * as ocr from '../../src/utils/voucherOcr.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const db = () => getPrisma();
const settle = <T>(ps: Promise<T>[]) => Promise.allSettled(ps);

/** Crea una cita SIN comprobante (queda PENDING_PAYMENT y puede expirar). */
async function bookWithoutVoucher(date = futureWorkingDate()) {
  const { res } = await book(date, { voucherData: undefined });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; startAt: string; endAt: string; accessToken: string };
}

describe('P4: RN-04 en la base de datos (EXCLUDE appointments_no_overlap)', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('turnos contiguos [11-14) y [14-17) conviven; una cita cancelada o borrada no bloquea', async () => {
    const first = (await book(futureWorkingDate())).res.body.data;
    const svc = await db().appointment.findUniqueOrThrow({ where: { id: first.id } });
    const base = {
      clientName: 'X', clientPhone: '+593900000000', clientEmail: 'x@test.com',
      serviceId: svc.serviceId, serviceName: svc.serviceName, length: svc.length,
      durationMin: 60, priceTotal: 10,
    };
    // Contiguo después: empieza justo cuando termina la primera
    const end = new Date(first.endAt);
    await expect(db().appointment.create({
      data: { ...base, startAt: end, endAt: new Date(end.getTime() + 3 * 3600_000) },
    })).resolves.toBeTruthy();
    // Mismo rango: la BD lo rechaza aunque la API no hubiera chequeado nada
    await expect(db().appointment.create({
      data: { ...base, startAt: new Date(first.startAt), endAt: new Date(first.endAt) },
    })).rejects.toThrow(/appointments_no_overlap/);
    // Mismo rango pero CANCELLED: no participa en la restricción
    await expect(db().appointment.create({
      data: { ...base, status: 'CANCELLED', startAt: new Date(first.startAt), endAt: new Date(first.endAt) },
    })).resolves.toBeTruthy();
    // Borrado lógico de la activa: el turno queda libre
    await db().appointment.update({ where: { id: first.id }, data: { deletedAt: new Date() } });
    await expect(db().appointment.create({
      data: { ...base, startAt: new Date(first.startAt), endAt: new Date(first.endAt) },
    })).resolves.toBeTruthy();
  });

  /*
   * Con EXCLUDE, varios INSERT simultáneos del mismo turno a veces caen en deadlock (40P01): Postgres
   * aborta uno y Prisma lo entrega como P2034. Sin reintento eso sería un 500 intermitente.
   * Se repite la carrera muchas veces porque el deadlock no aparece en cada ronda.
   */
  it('RN-04 a nivel de repositorio: 15 rondas × 20 INSERT simultáneos → 1 cita y 19 × 409 (nunca 500)', async () => {
    const svc = await db().catalogService.findFirstOrThrow({ where: { deletedAt: null } });
    for (let round = 0; round < 15; round++) {
      const startAt = new Date(Date.UTC(2031, 0, 1 + round, 13));
      const input = {
        clientId: null, clientName: 'X', clientPhone: '+593900000000', clientEmail: 'x@test.com',
        serviceId: svc.id, serviceName: svc.name, length: 'M' as const, effectIds: [], includeRemoval: false,
        startAt, endAt: new Date(startAt.getTime() + 3 * 3600_000), durationMin: 60, priceTotal: 10,
        durationMinMin: 60, durationMaxMin: 60, paymentDeadline: new Date(Date.now() + 15 * 60_000),
        depositAmount: 5, voucherPath: null, voucherUploadedAt: null,
        items: [{
          serviceId: svc.id, serviceName: svc.name, area: 'HANDS' as const, length: 'M' as const, effectIds: [],
          includeRemoval: false, price: 10, durationMinMin: 60, durationMaxMin: 60,
        }],
      };
      const results = await settle(
        Array.from({ length: 20 }, () => appointmentRepo.create({ ...input, id: randomUUID(), accessTokenHash: randomUUID() })),
      );
      const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(failed.map((f) => `${f.reason.status} ${f.reason.code}`)).toEqual(Array(19).fill('409 APPOINTMENT_OVERLAP'));
    }
  });

  it('una cita EXPIRED libera el turno de inmediato (sale del índice parcial)', async () => {
    const date = futureWorkingDate();
    const appt = await bookWithoutVoucher(date);
    // Plazo de pago vencido (carrito: cada cita guarda su payment_deadline)
    await db().appointment.update({
      where: { id: appt.id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000), paymentDeadline: new Date(Date.now() - 60_000) },
    });
    const again = await book(date);
    expect(again.res.status).toBe(201);
    expect(again.res.body.data.startAt).toBe(appt.startAt);
    expect((await db().appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('EXPIRED');
  });

  it('el depósito vigente se copia en la cita al reservar (base del resumen P6)', async () => {
    const admin = await loginAdmin();
    await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send({ depositAmount: 6.5 });
    const { res } = await book(futureWorkingDate());
    const row = await db().appointment.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(row.depositAmount.toNumber()).toBe(6.5);
    expect(res.body.data).not.toHaveProperty('depositAmount'); // el contrato JSON no cambia
  });

  it('RN-05: expira solo PENDING_PAYMENT sin comprobante con el plazo vencido', async () => {
    const stale = await bookWithoutVoucher(futureWorkingDate(3));
    const fresh = await bookWithoutVoucher(futureWorkingDate(4));
    const withVoucher = (await book(futureWorkingDate(5))).res.body.data;
    const old = new Date(Date.now() - 16 * 60_000);
    await db().appointment.updateMany({
      where: { id: { in: [stale.id, withVoucher.id] } },
      data: { createdAt: old, paymentDeadline: new Date(Date.now() - 60_000) },
    });

    expect(await expirePendingAppointments()).toBe(1);
    expect(await expirePendingAppointments()).toBe(0); // idempotente
    const status = async (id: string) => (await db().appointment.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(stale.id)).toBe('EXPIRED');
    expect(await status(fresh.id)).toBe('PENDING_PAYMENT');
    expect(await status(withVoucher.id)).toBe('PENDING_PAYMENT');
  });

  /*
   * Aprobar y rechazar la misma cita a la vez (ambas parten de PENDING_PAYMENT): con "leer y luego escribir"
   * todas ven PENDING_PAYMENT y todas responden éxito (la última pisa a las demás). Con el UPDATE condicionado
   * solo una cambia la fila; el resto recibe 409. (Aprobar y luego cancelar sí es válido: CONFIRMED -> CANCELLED.)
   */
  it('5 aprobaciones y 5 rechazos simultáneos: exactamente una gana, el resto recibe 409', async () => {
    for (let round = 0; round < 5; round++) {
      await resetData();
      const appt = (await book(futureWorkingDate())).res.body.data;
      const results = await settle(
        Array.from({ length: 10 }, (_, i) => (i % 2 ? appointmentService.approve(appt.id) : appointmentService.reject(appt.id))),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(ok).toHaveLength(1);
      expect(failed).toHaveLength(9);
      expect(new Set(failed.map((f) => f.reason.code))).toEqual(new Set(['INVALID_STATUS_TRANSITION']));
      const final = await db().appointment.findUniqueOrThrow({ where: { id: appt.id } });
      expect(final.status).toBe((ok[0] as PromiseFulfilledResult<{ status: string }>).value.status);
    }
  });

  it('el comprobante subido mientras la cita expira → 409 APPOINTMENT_EXPIRED y no se guarda', async () => {
    const appt = await bookWithoutVoucher();
    // El OCR "tarda": mientras tanto la cita expira
    vi.mocked(ocr.validateVoucherImage).mockImplementationOnce(async () => {
      await db().appointment.update({ where: { id: appt.id }, data: { status: 'EXPIRED' } });
      return { ok: true as const, text: '' };
    });
    const res = await request(app)
      .post(`${API}/appointments/${appt.id}/voucher`)
      .set({ 'X-Appointment-Token': appt.accessToken })
      .send({ voucherData: FAKE_VOUCHER });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPOINTMENT_EXPIRED');
    const row = await db().appointment.findUniqueOrThrow({ where: { id: appt.id } });
    expect(row.voucherPath).toBeNull();
  });

  it('cancelar con motivo escribe estado y bitácora en la misma transacción; la bitácora sale en orden', async () => {
    const admin = await loginAdmin();
    const appt = (await book(futureWorkingDate())).res.body.data;
    for (const note of ['uno', 'dos', 'tres']) {
      expect((await request(app).post(`${API}/admin/appointments/${appt.id}/log`).set(bearer(admin.token)).send({ note })).status).toBe(201);
    }
    await request(app).post(`${API}/admin/appointments/${appt.id}/cancel`).set(bearer(admin.token)).send({ reason: 'lluvia' });
    const logs = await request(app).get(`${API}/admin/appointments/${appt.id}/logs`).set(bearer(admin.token));
    expect(logs.body.data.map((l: { note: string }) => l.note)).toEqual(['uno', 'dos', 'tres', 'Cancelled: lluvia']);
  });

  it('RN-01: ids inválidos en citas → 404, nunca 500', async () => {
    const admin = await loginAdmin();
    expect((await request(app).get(`${API}/appointments/abc`)).status).toBe(404);
    expect((await request(app).post(`${API}/admin/appointments/abc/approve`).set(bearer(admin.token))).status).toBe(404);
    expect((await request(app).get(`${API}/admin/appointments/abc/logs`).set(bearer(admin.token))).status).toBe(404);
    expect((await request(app).post(`${API}/admin/appointments/abc/log`).set(bearer(admin.token)).send({ note: 'x' })).status).toBe(404);
  });
});

describe('P4: recordatorios idempotentes', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('dos ejecuciones simultáneas reclaman el mismo recordatorio: solo una lo envía', async () => {
    const appt = (await book(futureWorkingDate())).res.body.data;
    await db().appointment.update({ where: { id: appt.id }, data: { status: 'CONFIRMED' } });
    for (const kind of ['email', 'whatsapp1h'] as const) {
      const claims = await Promise.all(Array.from({ length: 10 }, () => appointmentRepo.claimReminder(kind, appt.id, new Date())));
      expect(claims.filter(Boolean)).toHaveLength(1);
    }
    const row = await db().appointment.findUniqueOrThrow({ where: { id: appt.id } });
    expect(row.remindedAt).not.toBeNull();
    expect(row.reminder1hStatus).toBe('SENT');
  });

  it('solo se buscan citas CONFIRMED dentro de la ventana y sin recordatorio', async () => {
    const appt = (await book(futureWorkingDate())).res.body.data;
    const start = new Date(appt.startAt);
    const window = (kind: 'email' | 'whatsapp1h') =>
      appointmentRepo.listReminderCandidates(kind, new Date(start.getTime() - 60_000), new Date(start.getTime() + 60_000));
    expect(await window('email')).toHaveLength(0); // sigue PENDING_PAYMENT
    await db().appointment.update({ where: { id: appt.id }, data: { status: 'CONFIRMED' } });
    expect(await window('email')).toHaveLength(1);
    await appointmentRepo.claimReminder('email', appt.id, new Date());
    expect(await window('email')).toHaveLength(0);
    expect(await window('whatsapp1h')).toHaveLength(1); // marcas independientes
  });
});

describe('P4: inventario en PostgreSQL', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('CRUD con decimales, borrado lógico e ids inválidos → 404', async () => {
    const admin = await loginAdmin();
    const auth = bearer(admin.token);
    const created = await request(app).post(`${API}/admin/inventory`).set(auth)
      .send({ name: 'Acetona', quantity: 2.5, unit: 'L', cost: 7.99, criticalThreshold: 0.5, purchasedAt: '2026-11-30T15:00:00.000Z' });
    expect(created.status).toBe(201);
    expect(created.body.data).toEqual(expect.objectContaining({
      quantity: 2.5, cost: 7.99, criticalThreshold: 0.5, purchasedAt: '2026-11-30T15:00:00.000Z', brand: null, deletedAt: null,
    }));
    const id = created.body.data.id;

    const upd = await request(app).put(`${API}/admin/inventory/${id}`).set(auth).send({ quantity: 1.25 });
    expect(upd.body.data.quantity).toBe(1.25);
    expect(upd.body.data.cost).toBe(7.99);

    expect((await request(app).put(`${API}/admin/inventory/${id}`).set(auth).send({ purchasedAt: 'ayer' })).status).toBe(422);
    expect((await request(app).delete(`${API}/admin/inventory/${id}`).set(auth)).status).toBe(200);
    expect((await request(app).delete(`${API}/admin/inventory/${id}`).set(auth)).status).toBe(404);
    expect((await request(app).get(`${API}/admin/inventory`).set(auth)).body.data).toHaveLength(0);
    expect(await db().inventoryItem.count()).toBe(1); // borrado lógico: la fila sigue
    expect((await request(app).put(`${API}/admin/inventory/abc`).set(auth).send({ quantity: 1 })).status).toBe(404);
  });
});

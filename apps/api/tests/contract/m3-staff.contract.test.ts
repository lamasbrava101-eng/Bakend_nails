/**
 * Contrato M3 — Panel de staff con roles diferenciados (Administradora / Manicurista),
 * aprobación de comprobantes, registro del trabajo realizado, configuración e inventario.
 * Red de seguridad del Módulo 5 (P0).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  bearer,
  book,
  expectAppointmentShape,
  futureWorkingDate,
  loginAdmin,
  loginManicurist,
  registerClient,
  resetData,
} from '../helpers.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

describe('Contrato M3: staff y roles', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('agenda de administración: ADMIN 200; manicurista y clienta 403; sin sesión 401', async () => {
    const { res } = await book(futureWorkingDate());
    const admin = await loginAdmin();
    const list = await request(app).get(`${API}/admin/appointments`).set(bearer(admin.token));
    expect(list.status).toBe(200);
    expect(list.body.data.map((a: { id: string }) => a.id)).toContain(res.body.data.id);
    for (const a of list.body.data) expectAppointmentShape(a, expect);

    const mani = await loginManicurist();
    expect((await request(app).get(`${API}/admin/appointments`).set(bearer(mani.token))).status).toBe(403);
    const client = await registerClient('cl@test.com');
    expect((await request(app).get(`${API}/admin/appointments`).set(bearer(client.token))).status).toBe(403);
    expect((await request(app).get(`${API}/admin/appointments`)).status).toBe(401);
  });

  it('agenda de staff (GET /appointments?date=): ADMIN y MANICURIST ven la ubicación; clienta 403', async () => {
    const date = futureWorkingDate();
    const other = futureWorkingDate(5);
    const a = await book(date);
    await book(other);

    const mani = await loginManicurist();
    const res = await request(app).get(`${API}/appointments`).query({ date }).set(bearer(mani.token));
    expect(res.status).toBe(200);
    expect(res.body.data.map((x: { id: string }) => x.id)).toEqual([a.res.body.data.id]);
    expect(res.body.data[0]).toHaveProperty('salonLocation');

    const admin = await loginAdmin();
    expect((await request(app).get(`${API}/appointments`).set(bearer(admin.token))).status).toBe(200);

    const client = await registerClient('cl2@test.com');
    expect((await request(app).get(`${API}/appointments`).set(bearer(client.token))).status).toBe(403);
  });

  it('aprobar comprobante: PENDING_PAYMENT → CONFIRMED; repetir → 409 INVALID_STATUS_TRANSITION', async () => {
    const { res } = await book(futureWorkingDate());
    const admin = await loginAdmin();
    const ok = await request(app).post(`${API}/admin/appointments/${res.body.data.id}/approve`).set(bearer(admin.token));
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('CONFIRMED');
    const again = await request(app).post(`${API}/admin/appointments/${res.body.data.id}/approve`).set(bearer(admin.token));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('rechazar comprobante: PENDING_PAYMENT → CANCELLED y libera el turno', async () => {
    const date = futureWorkingDate();
    const { res, block } = await book(date);
    const admin = await loginAdmin();
    const rej = await request(app).post(`${API}/admin/appointments/${res.body.data.id}/reject`).set(bearer(admin.token));
    expect(rej.status).toBe(200);
    expect(rej.body.data.status).toBe('CANCELLED');
    const day = await request(app).get(`${API}/availability`).query({ date });
    expect(day.body.data.blocks.find((b: { startAt: string }) => b.startAt === block.startAt).available).toBe(true);
  });

  it('manicurista registra el trabajo realizado: CONFIRMED → COMPLETED con notas y autor', async () => {
    const { res } = await book(futureWorkingDate());
    const id = res.body.data.id;
    const admin = await loginAdmin();
    const mani = await loginManicurist();

    const early = await request(app).patch(`${API}/appointments/${id}/complete`).set(bearer(mani.token)).send({});
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    await request(app).post(`${API}/admin/appointments/${id}/approve`).set(bearer(admin.token));
    const done = await request(app)
      .patch(`${API}/appointments/${id}/complete`)
      .set(bearer(mani.token))
      .send({ workNotes: 'Acrílico rosa nude', attendedShift: '08:00 - 11:00' });
    expect(done.status).toBe(200);
    expectAppointmentShape(done.body.data, expect);
    expect(done.body.data).toEqual(
      expect.objectContaining({
        status: 'COMPLETED',
        workNotes: 'Acrílico rosa nude',
        attendedShift: '08:00 - 11:00',
        attendedAt: expect.any(String),
        completedByUserId: mani.user.id,
        completedByRole: 'MANICURIST',
      }),
    );

    const twice = await request(app).patch(`${API}/appointments/${id}/complete`).set(bearer(mani.token)).send({});
    expect(twice.status).toBe(409);

    const client = await registerClient('cl3@test.com');
    const forbidden = await request(app).patch(`${API}/appointments/${id}/complete`).set(bearer(client.token)).send({});
    expect(forbidden.status).toBe(403);
  });

  it('cancelación por administradora con motivo queda en la bitácora; estados finales → 409', async () => {
    const { res } = await book(futureWorkingDate());
    const id = res.body.data.id;
    const admin = await loginAdmin();
    const cancel = await request(app)
      .post(`${API}/admin/appointments/${id}/cancel`)
      .set(bearer(admin.token))
      .send({ reason: 'Clienta pidió reprogramar' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.status).toBe('CANCELLED');

    const note = await request(app).post(`${API}/admin/appointments/${id}/log`).set(bearer(admin.token)).send({ note: 'Llamada realizada' });
    expect(note.status).toBe(201);

    const logs = await request(app).get(`${API}/admin/appointments/${id}/logs`).set(bearer(admin.token));
    expect(logs.status).toBe(200);
    const notes = logs.body.data.map((l: { note: string }) => l.note);
    expect(notes).toEqual(['Cancelled: Clienta pidió reprogramar', 'Llamada realizada']);
    for (const l of logs.body.data) {
      expect(l).toEqual(expect.objectContaining({ id: expect.any(String), appointmentId: id, createdAt: expect.any(String) }));
    }

    const again = await request(app).post(`${API}/admin/appointments/${id}/cancel`).set(bearer(admin.token)).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('configuración del estudio: solo ADMIN modifica; el staff ve la ubicación privada', async () => {
    const admin = await loginAdmin();
    const mani = await loginManicurist();
    const client = await registerClient('cl4@test.com');
    const patch = { homeWelcomeTitle: 'Hola', exactAddress: 'Av. Siempre Viva 742' };

    expect((await request(app).put(`${API}/studio-config`).set(bearer(mani.token)).send(patch)).status).toBe(403);
    expect((await request(app).put(`${API}/studio-config`).set(bearer(client.token)).send(patch)).status).toBe(403);
    expect((await request(app).put(`${API}/studio-config`).send(patch)).status).toBe(401);

    const put = await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send(patch);
    expect(put.status).toBe(200);
    expect(put.body.data.homeWelcomeTitle).toBe('Hola');

    const patched = await request(app).patch(`${API}/studio-config`).set(bearer(admin.token)).send({ brandName: 'Nb_nails Studio' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.homeWelcomeTitle).toBe('Hola');
    expect(patched.body.data.brandName).toBe('Nb_nails Studio');

    const staffView = await request(app).get(`${API}/studio-config`).set(bearer(mani.token));
    expect(staffView.body.data.exactAddress).toBe('Av. Siempre Viva 742');
    const clientView = await request(app).get(`${API}/studio-config`).set(bearer(client.token));
    expect(clientView.body.data).not.toHaveProperty('exactAddress');

    const cfg = staffView.body.data;
    expect(cfg).toEqual(
      expect.objectContaining({
        depositAmount: expect.any(Number),
        accounts: expect.any(Array),
        shifts: expect.any(Array),
        workingDays: expect.any(Array),
        blockedDates: expect.any(Array),
        blockedSlots: expect.any(Array),
        brandName: expect.any(String),
        punctualityPolicy: expect.any(String),
      }),
    );

    const bad = await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send({ foo: 'bar' });
    expect(bad.status).toBe(422);
  });

  it('clientas (GET /admin/clients): staff ve historial y alergias; clienta 403', async () => {
    const client = await registerClient('ficha@test.com', { firstName: 'Ana', phone: '0998887777' });
    await request(app).put(`${API}/clients/${client.user.id}/tech-sheet`).set(bearer(client.token)).send({ allergies: 'acetona' });
    const { res } = await book(futureWorkingDate(), { clientId: client.user.id, clientEmail: 'ficha@test.com' }, client);

    for (const staff of [await loginAdmin(), await loginManicurist()]) {
      const list = await request(app).get(`${API}/admin/clients`).set(bearer(staff.token));
      expect(list.status).toBe(200);
      const ana = list.body.data.find((c: { id: string }) => c.id === client.user.id);
      expect(ana).toEqual(
        expect.objectContaining({
          email: 'ficha@test.com',
          firstName: 'Ana',
          allergies: 'acetona',
          totalAppointments: 1,
          confirmedOrCompletedCount: 0,
        }),
      );
      expect(ana.history[0]).toEqual(
        expect.objectContaining({ id: res.body.data.id, status: 'PENDING_PAYMENT', startTime: '08:00', endTime: '11:00' }),
      );
    }

    expect((await request(app).get(`${API}/admin/clients`).set(bearer(client.token))).status).toBe(403);
  });

  it('inventario: CRUD solo ADMIN con borrado lógico; manicurista 403', async () => {
    const admin = await loginAdmin();
    const created = await request(app)
      .post(`${API}/inventory`)
      .set(bearer(admin.token))
      .send({ name: 'Monómero', quantity: 2, unit: 'frasco', cost: 12.5, criticalThreshold: 1 });
    expect(created.status).toBe(201);
    expect(created.body.data).toEqual(expect.objectContaining({ id: expect.any(String), quantity: 2, cost: 12.5 }));

    const id = created.body.data.id;
    const upd = await request(app).put(`${API}/inventory/${id}`).set(bearer(admin.token)).send({ quantity: 1 });
    expect(upd.status).toBe(200);
    expect(upd.body.data.quantity).toBe(1);

    const viaAdmin = await request(app).get(`${API}/admin/inventory`).set(bearer(admin.token));
    expect(viaAdmin.body.data.map((i: { id: string }) => i.id)).toContain(id);

    const del = await request(app).delete(`${API}/inventory/${id}`).set(bearer(admin.token));
    expect(del.status).toBe(200);
    const list = await request(app).get(`${API}/inventory`).set(bearer(admin.token));
    expect(list.body.data.map((i: { id: string }) => i.id)).not.toContain(id);

    const mani = await loginManicurist();
    expect((await request(app).get(`${API}/inventory`).set(bearer(mani.token))).status).toBe(403);
  });
});

/**
 * Contrato M4 — Citas de la clienta (Próximas / Historial, cancelación que libera el turno)
 * y recordatorios automáticos 1 h antes (RF-06, RN-08). Red de seguridad del Módulo 5 (P0).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  availability,
  bearer,
  book,
  expectAppointmentShape,
  futureWorkingDate,
  loginAdmin,
  loginManicurist,
  registerClient,
  resetData,
} from '../helpers.js';
import { processWhatsApp1hReminders } from '../../src/services/reminder.service.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const wa = vi.hoisted(() => ({
  sendWhatsAppReminder: vi.fn(async (input: { recipient: string; to: string }) => ({
    ok: true,
    provider: 'mock',
    recipient: input.recipient,
    to: input.to,
  })),
}));
vi.mock('../../src/services/whatsapp.service.js', () => wa);

describe('Contrato M4: citas de la clienta y recordatorios', () => {
  beforeEach(async () => {
    await resetData();
    wa.sendWhatsAppReminder.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('GET /my-appointments: 401 sin sesión, 403 para staff', async () => {
    expect((await request(app).get(`${API}/my-appointments`)).status).toBe(401);
    const mani = await loginManicurist();
    expect((await request(app).get(`${API}/my-appointments`).set(bearer(mani.token))).status).toBe(403);
  });

  it('RN-01: cada clienta ve solo sus citas', async () => {
    const ana = await registerClient('ana@test.com');
    const bea = await registerClient('bea@test.com');
    const { res } = await book(futureWorkingDate(), { clientId: ana.user.id, clientEmail: 'ana@test.com' }, ana);

    const mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((a: { id: string }) => a.id)).toEqual([res.body.data.id]);
    expectAppointmentShape(mine.body.data[0], expect);

    const others = await request(app).get(`${API}/my-appointments`).set(bearer(bea.token));
    expect(others.body.data).toEqual([]);
  });

  it('respaldo: una cita sin clientId se asocia por correo a su dueña', async () => {
    const ana = await registerClient('legacy@test.com');
    const { res } = await book(futureWorkingDate(), { clientEmail: 'Legacy@Test.com' });
    const mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data.map((a: { id: string }) => a.id)).toEqual([res.body.data.id]);
  });

  it('ubicación en "mis citas": oculta sin comprobante, visible al confirmar', async () => {
    const ana = await registerClient('ubic@test.com');
    const admin = await loginAdmin();
    await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send({ exactAddress: 'Dirección secreta' });
    // Sin comprobante (regla del carrito: con comprobante aceptado ya se revelaría)
    const { res } = await book(futureWorkingDate(), { clientId: ana.user.id, voucherData: undefined }, ana);

    let mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0]).not.toHaveProperty('salonLocation');

    await request(app).post(`${API}/admin/appointments/${res.body.data.id}/approve`).set(bearer(admin.token));
    mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0].salonLocation.exactAddress).toBe('Dirección secreta');
  });

  it('cancelar una cita propia futura la deja CANCELLED, libera el turno y permite volver a reservarlo', async () => {
    const ana = await registerClient('cancel@test.com');
    const date = futureWorkingDate();
    const { res, block } = await book(date, { clientId: ana.user.id }, ana);

    const cancel = await request(app)
      .post(`${API}/my-appointments/${res.body.data.id}/cancel`)
      .set(bearer(ana.token))
      .send({ reason: 'No puedo asistir' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.status).toBe('CANCELLED');

    const day = await availability(date);
    expect(day.blocks.find((b) => b.startAt === block.startAt)?.available).toBe(true);
    const rebook = await book(date);
    expect(rebook.res.status).toBe(201);
    expect(rebook.res.body.data.startAt).toBe(block.startAt);

    const admin = await loginAdmin();
    const logs = await request(app).get(`${API}/admin/appointments/${res.body.data.id}/logs`).set(bearer(admin.token));
    expect(logs.body.data.map((l: { note: string }) => l.note)).toContain('Cancelled by client: No puedo asistir');

    const again = await request(app).post(`${API}/my-appointments/${res.body.data.id}/cancel`).set(bearer(ana.token)).send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('RN-01: cancelar la cita de otra clienta → 404', async () => {
    const ana = await registerClient('a1@test.com');
    const bea = await registerClient('b1@test.com');
    const { res } = await book(futureWorkingDate(), { clientId: ana.user.id, clientEmail: 'a1@test.com' }, ana);
    const r = await request(app).post(`${API}/my-appointments/${res.body.data.id}/cancel`).set(bearer(bea.token)).send({});
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });

  it('no se puede cancelar una cita ya iniciada → 409 CANCEL_NOT_ALLOWED', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    const ana = await registerClient('tarde@test.com');
    const { res, block } = await book(futureWorkingDate(), { clientId: ana.user.id }, ana);

    vi.setSystemTime(new Date(new Date(block.startAt).getTime() + 5 * 60 * 1000));
    // nuevo token emitido con el reloj adelantado (el anterior ya habría vencido)
    const relogin = await request(app).post(`${API}/auth/login`).send({ email: 'tarde@test.com', password: 'password123' });
    const r = await request(app)
      .post(`${API}/my-appointments/${res.body.data.id}/cancel`)
      .set(bearer(relogin.body.data.accessToken))
      .send({});
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('CANCEL_NOT_ALLOWED');
  });

  it('RN-08: recordatorio WhatsApp 1 h antes solo a citas CONFIRMED y una sola vez', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    const date = futureWorkingDate();
    const day = await availability(date);
    const confirmedBlock = day.blocks[0];

    // Reloj 2 h antes: reservar dos turnos y confirmar solo uno
    vi.setSystemTime(new Date(new Date(confirmedBlock.startAt).getTime() - 2 * 60 * 60 * 1000));
    const admin = await loginAdmin();
    const confirmed = await book(date);
    await request(app).post(`${API}/admin/appointments/${confirmed.res.body.data.id}/approve`).set(bearer(admin.token));

    // Fuera de la ventana (2 h antes): no envía nada
    await processWhatsApp1hReminders();
    expect(wa.sendWhatsAppReminder).not.toHaveBeenCalled();

    // Exactamente 1 h antes: envía a clienta, manicurista y administradora
    vi.setSystemTime(new Date(new Date(confirmedBlock.startAt).getTime() - 60 * 60 * 1000));
    await processWhatsApp1hReminders();
    expect(wa.sendWhatsAppReminder).toHaveBeenCalledTimes(3);
    expect(wa.sendWhatsAppReminder.mock.calls.map((c) => c[0].recipient).sort()).toEqual(['admin', 'client', 'manicurist']);

    // Idempotente: una segunda pasada no reenvía
    await processWhatsApp1hReminders();
    expect(wa.sendWhatsAppReminder).toHaveBeenCalledTimes(3);

    const relogin = await loginAdmin();
    const list = await request(app).get(`${API}/admin/appointments`).set(bearer(relogin.token));
    const appt = list.body.data.find((a: { id: string }) => a.id === confirmed.res.body.data.id);
    expect(appt.reminder1hStatus).toBe('SENT');
    expect(appt.reminder1hSentAt).toEqual(expect.any(String));
  });

  it('RN-08: una cita PENDING_PAYMENT no recibe recordatorio', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    const date = futureWorkingDate();
    const day = await availability(date);
    vi.setSystemTime(new Date(new Date(day.blocks[0].startAt).getTime() - 60 * 60 * 1000));
    const pending = await book(date);
    expect(pending.res.body.data.startAt).toBe(day.blocks[0].startAt);
    expect(pending.res.body.data.status).toBe('PENDING_PAYMENT');
    await processWhatsApp1hReminders();
    expect(wa.sendWhatsAppReminder).not.toHaveBeenCalled();
  });
});

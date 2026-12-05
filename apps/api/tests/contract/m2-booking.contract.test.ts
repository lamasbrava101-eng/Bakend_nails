/**
 * Contrato M2 — Reservas por turnos de 3 h con depósito de $5.00 (RF-04, RF-05, RN-04..06)
 * y privacidad de ubicación. Red de seguridad del Módulo 5 (P0).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  FAKE_VOUCHER,
  availability,
  bearer,
  book,
  bookingBody,
  catalogFixture,
  expectAppointmentShape,
  futureWorkingDate,
  loginAdmin,
  resetData,
  withToken,
} from '../helpers.js';

const ocr = vi.hoisted(() => ({
  validateVoucherImage: vi.fn(async (..._args: unknown[]) => ({ ok: true as const, text: '' })),
}));
vi.mock('../../src/utils/voucherOcr.js', () => ocr);

function nextSunday(): string {
  const d = new Date(`${futureWorkingDate(3)}T12:00:00.000Z`);
  while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

describe('Contrato M2: reservas y depósito', () => {
  beforeEach(async () => {
    await resetData();
    ocr.validateVoucherImage.mockReset();
    ocr.validateVoucherImage.mockImplementation(async () => ({ ok: true as const, text: '' }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('disponibilidad: 4 turnos de 3 h en hora de Guayaquil (UTC-5), libres al inicio', async () => {
    const date = futureWorkingDate();
    const day = await availability(date);
    expect(day.dayBlocked).toBe(false);
    expect(day.blocks.map((b) => `${b.start}-${b.end}`)).toEqual(['08:00-11:00', '11:00-14:00', '14:00-17:00', '17:00-20:00']);
    expect(day.blocks[0].startAt).toBe(`${date}T13:00:00.000Z`);
    expect(day.blocks[0].endAt).toBe(`${date}T16:00:00.000Z`);
    expect(day.blocks.every((b) => b.available)).toBe(true);
  });

  it('domingo (día no laborable) aparece bloqueado', async () => {
    const day = await availability(nextSunday());
    expect(day.dayBlocked).toBe(true);
    expect(day.blocks.every((b) => !b.available)).toBe(true);
  });

  it('fecha inválida en disponibilidad → 422', async () => {
    const res = await request(app).get(`${API}/availability`).query({ date: '02-12-2026' });
    expect(res.status).toBe(422);
  });

  it('reserva: nace PENDING_PAYMENT, ocupa el turno completo y copia precio de la cotización', async () => {
    const date = futureWorkingDate();
    const { res, block, fixture } = await book(date);
    expect(res.status).toBe(201);
    const appt = res.body.data;
    expectAppointmentShape(appt, expect);
    expect(appt.status).toBe('PENDING_PAYMENT');
    expect(appt.startAt).toBe(block.startAt);
    expect(appt.endAt).toBe(block.endAt);
    expect(appt.voucherUploadedAt).toEqual(expect.any(String));
    expect(appt.voucherUrl).toEqual(expect.any(String));
    // Carrito: con el comprobante aceptado por el OCR la clienta ya ve la ubicación
    expect(appt).toHaveProperty('salonLocation');

    const quote = await request(app)
      .post(`${API}/quote`)
      .send({ serviceId: fixture.serviceId, length: 'M', effectIds: fixture.effectIds, includeRemoval: false });
    expect(appt.priceTotal).toBe(quote.body.data.priceTotal);
    expect(appt.durationMin).toBe(quote.body.data.durationMin);

    const after = await availability(date);
    expect(after.blocks.find((b) => b.startAt === block.startAt)?.available).toBe(false);
  });

  it('RN-04: mismo turno ocupado → 409 APPOINTMENT_OVERLAP', async () => {
    const date = futureWorkingDate();
    const { block, fixture } = await book(date);
    const again = await request(app)
      .post(`${API}/appointments`)
      .send(bookingBody(block.startAt, fixture, { voucherData: FAKE_VOUCHER, clientEmail: 'otra@test.com' }));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('APPOINTMENT_OVERLAP');
  });

  it('RN-04: turnos contiguos [inicio, fin) no se solapan', async () => {
    const date = futureWorkingDate();
    const first = await book(date);
    const second = await book(date);
    expect(first.res.status).toBe(201);
    expect(second.res.status).toBe(201);
    expect(second.res.body.data.startAt).toBe(first.res.body.data.endAt);
  });

  it('hora que no corresponde a un turno → 422', async () => {
    const fixture = await catalogFixture();
    const date = futureWorkingDate();
    const res = await request(app)
      .post(`${API}/appointments`)
      .send(bookingBody(`${date}T14:30:00.000Z`, fixture, { voucherData: FAKE_VOUCHER }));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('campo no esperado en la reserva → 422 (Zod strict)', async () => {
    const fixture = await catalogFixture();
    const day = await availability(futureWorkingDate());
    const res = await request(app)
      .post(`${API}/appointments`)
      .send(bookingBody(day.blocks[0].startAt, fixture, { priceTotal: 1 }));
    expect(res.status).toBe(422);
  });

  it('bloqueos de la administradora: día completo y turno individual', async () => {
    const admin = await loginAdmin();
    const date = futureWorkingDate();
    const otherDate = futureWorkingDate(5);
    const put = await request(app)
      .put(`${API}/studio-config`)
      .set(bearer(admin.token))
      .send({ blockedDates: [otherDate], blockedSlots: [{ date, startTime: '08:00' }] });
    expect(put.status).toBe(200);

    const blockedDay = await availability(otherDate);
    expect(blockedDay.dayBlocked).toBe(true);

    const day = await availability(date);
    expect(day.blocks.find((b) => b.start === '08:00')?.available).toBe(false);
    expect(day.blocks.find((b) => b.start === '11:00')?.available).toBe(true);

    const fixture = await catalogFixture();
    const res = await request(app)
      .post(`${API}/appointments`)
      .send(bookingBody(day.blocks[0].startAt, fixture, { voucherData: FAKE_VOUCHER }));
    expect(res.status).toBe(422);
  });

  it('comprobante en paso separado: POST /appointments/:id/voucher', async () => {
    const date = futureWorkingDate();
    const fixture = await catalogFixture();
    const day = await availability(date);
    const created = await request(app).post(`${API}/appointments`).send(bookingBody(day.blocks[1].startAt, fixture));
    expect(created.status).toBe(201);
    expect(created.body.data.voucherUploadedAt).toBeNull();

    const up = await request(app)
      .post(`${API}/appointments/${created.body.data.id}/voucher`)
      .set(withToken(created))
      .send({ voucherData: FAKE_VOUCHER });
    expect(up.status).toBe(200);
    expectAppointmentShape(up.body.data, expect);
    expect(up.body.data.status).toBe('PENDING_PAYMENT');
    expect(up.body.data.voucherUploadedAt).toEqual(expect.any(String));

    const empty = await request(app).post(`${API}/appointments/${created.body.data.id}/voucher`).send({});
    expect(empty.status).toBe(422);
  });

  it('comprobante rechazado por OCR → 400 VALIDATION_ERROR y no se crea la cita', async () => {
    ocr.validateVoucherImage.mockImplementation(async () => ({ ok: false as const, message: 'Comprobante inválido' }) as never);
    const date = futureWorkingDate();
    const { res, block } = await book(date);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const day = await availability(date);
    expect(day.blocks.find((b) => b.startAt === block.startAt)?.available).toBe(true);
  });

  it('RN-05/06: sin comprobante expira a los 15 min y libera el turno', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    const date = futureWorkingDate();
    const fixture = await catalogFixture();
    const day = await availability(date);
    const created = await request(app).post(`${API}/appointments`).send(bookingBody(day.blocks[2].startAt, fixture));
    expect(created.status).toBe(201);

    vi.setSystemTime(new Date(Date.now() + 16 * 60 * 1000));
    const get = await request(app).get(`${API}/appointments/${created.body.data.id}`).set(withToken(created));
    expect(get.status).toBe(200);
    expect(get.body.data.status).toBe('EXPIRED');

    const after = await availability(date);
    expect(after.blocks[2].available).toBe(true);

    const late = await request(app)
      .post(`${API}/appointments/${created.body.data.id}/voucher`)
      .set(withToken(created))
      .send({ voucherData: FAKE_VOUCHER });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('APPOINTMENT_EXPIRED');
  });

  it('RN-05: con comprobante cargado no expira a los 15 min', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    const { res } = await book(futureWorkingDate());
    vi.setSystemTime(new Date(Date.now() + 30 * 60 * 1000));
    const get = await request(app).get(`${API}/appointments/${res.body.data.id}`).set(withToken(res));
    expect(get.body.data.status).toBe('PENDING_PAYMENT');
  });

  it('cita inexistente → 404', async () => {
    const res = await request(app).get(`${API}/appointments/00000000-0000-0000-0000-000000000000`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('privacidad de ubicación: oculta al público y en PENDING_PAYMENT; visible al confirmar', async () => {
    const admin = await loginAdmin();
    await request(app)
      .put(`${API}/studio-config`)
      .set(bearer(admin.token))
      .send({ exactAddress: 'Calle Falsa 123', arrivalReference: 'Portón blanco', mapsUrl: 'https://maps.example.com/x' });

    const publicCfg = await request(app).get(`${API}/studio-config`);
    expect(publicCfg.status).toBe(200);
    expect(publicCfg.body.data).not.toHaveProperty('exactAddress');
    expect(publicCfg.body.data).not.toHaveProperty('mapsUrl');
    expect(publicCfg.body.data.depositAmount).toBe(5);

    // Sin comprobante todavía: la ubicación no se revela (regla del carrito)
    const { res } = await book(futureWorkingDate(), { voucherData: undefined });
    const id = res.body.data.id;
    const pending = await request(app).get(`${API}/appointments/${id}`).set(withToken(res));
    expect(pending.body.data).not.toHaveProperty('salonLocation');

    const approved = await request(app).post(`${API}/admin/appointments/${id}/approve`).set(bearer(admin.token));
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('CONFIRMED');

    const confirmed = await request(app).get(`${API}/appointments/${id}`).set(withToken(res));
    expect(confirmed.body.data.salonLocation).toEqual({
      exactAddress: 'Calle Falsa 123',
      arrivalReference: 'Portón blanco',
      mapsUrl: 'https://maps.example.com/x',
    });
  });

  /**
   * RN-04 bajo concurrencia. El chequeo previo de la API ocurre antes del `await` del OCR, así que
   * varias reservas simultáneas lo pasan; la restricción EXCLUDE de PostgreSQL deja entrar solo una
   * y el resto recibe 409 APPOINTMENT_OVERLAP (P4; antes de P4 era `it.fails`: se creaban 20 de 20).
   */
  it('RN-04 concurrencia: 20 reservas simultáneas del mismo turno → 1 sola cita', async () => {
    ocr.validateVoucherImage.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ ok: true as const, text: '' }), 30)),
    );
    const date = futureWorkingDate();
    const fixture = await catalogFixture();
    const day = await availability(date);
    const startAt = day.blocks[3].startAt;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app)
          .post(`${API}/appointments`)
          .send(bookingBody(startAt, fixture, { voucherData: FAKE_VOUCHER, clientEmail: `c${i}@test.com` })),
      ),
    );
    const created = results.filter((r) => r.status === 201);
    const overlaps = results.filter((r) => r.status === 409 && r.body.error.code === 'APPOINTMENT_OVERLAP');
    expect(created).toHaveLength(1);
    expect(overlaps).toHaveLength(19);
  });
});

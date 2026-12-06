/**
 * Carrito de servicios, horario de atención y pago inmediato (feature/carrito, Fase 2).
 * Reglas aprobadas: solo los servicios suman tiempo; inicio + duraciónMáxima ≤ cierre (la limpieza no cuenta
 * al final del día); la cita reserva [inicio, inicio + máx + limpieza); expira según paymentDeadline.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  bearer,
  FAKE_VOUCHER,
  futureWorkingDate,
  loginAdmin,
  loginManicurist,
  registerClient,
  resetData,
  withToken,
  type Session,
} from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { localTimeToUtc } from '../../src/utils/time.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const db = () => getPrisma();
const at = (date: string, hhmm: string) => localTimeToUtc(date, hhmm).toISOString();

interface Fixture {
  admin: Session;
  softGel: string; // 150–180 min, manos
  pedicure: string; // 60–70 min, pies (sembrado)
  effectId: string;
}

async function fixture(): Promise<Fixture> {
  const admin = await loginAdmin();
  const created = await request(app)
    .post(`${API}/catalog/services`)
    .set(bearer(admin.token))
    .send({ name: 'Soft Gel Prueba', category: 'SOFT_GEL', basePrice: 25, durationMinMin: 150, durationMaxMin: 180 });
  expect(created.status).toBe(201);
  const services = (await request(app).get(`${API}/catalog/services`)).body.data as Array<{ id: string; name: string }>;
  const effects = (await request(app).get(`${API}/catalog/effects`)).body.data as Array<{ id: string; type: string }>;
  return {
    admin,
    softGel: created.body.data.id,
    pedicure: services.find((s) => s.name === 'Pedicure')!.id,
    effectId: effects.find((e) => e.type === 'EFFECT')!.id,
  };
}

function cartBody(startAt: string, items: unknown[], extra: Record<string, unknown> = {}) {
  return { clientName: 'Clienta Carrito', clientPhone: '0991234567', clientEmail: 'carrito@test.com', startAt, items, ...extra };
}

async function starts(date: string, max: number, min = max): Promise<string[]> {
  const res = await request(app).get(`${API}/availability`).query({ date, durationMaxMin: max, durationMinMin: min });
  expect(res.status).toBe(200);
  return (res.body.data.starts as Array<{ start: string }>).map((s) => s.start);
}

describe('Carrito: duración, horarios calculados y pago inmediato', () => {
  let f: Fixture;
  beforeEach(async () => {
    await resetData();
    f = await fixture();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('suma de rangos: Soft Gel (150–180) + Pedicure (60–70) = 210–250 min', async () => {
    const res = await request(app)
      .post(`${API}/quote`)
      .send({ items: [{ serviceId: f.softGel, length: 'M' }, { serviceId: f.pedicure }] });
    expect(res.status).toBe(200);
    expect(res.body.data.durationMinMin).toBe(210);
    expect(res.body.data.durationMaxMin).toBe(250);
    expect(res.body.data.items.map((i: { durationMinMin: number; durationMaxMin: number }) => [i.durationMinMin, i.durationMaxMin]))
      .toEqual([[150, 180], [60, 70]]);
    expect(res.body.data.items[1].length).toBeNull(); // pies: sin largo
  });

  it('el largo y los efectos cambian el precio, pero no la duración ni las horas disponibles', async () => {
    const short = await request(app).post(`${API}/quote`).send({ items: [{ serviceId: f.softGel, length: 'S' }] });
    const long = await request(app)
      .post(`${API}/quote`)
      .send({ items: [{ serviceId: f.softGel, length: 'XL', effectIds: [f.effectId], includeRemoval: true }] });
    expect(long.body.data.priceTotal).toBeGreaterThan(short.body.data.priceTotal);
    expect([long.body.data.durationMinMin, long.body.data.durationMaxMin]).toEqual([150, 180]);
    expect([short.body.data.durationMinMin, short.body.data.durationMaxMin]).toEqual([150, 180]);

    const date = futureWorkingDate();
    expect(await starts(date, long.body.data.durationMaxMin)).toEqual(await starts(date, short.body.data.durationMaxMin));
  });

  it('no se ofrecen horas que pasen del cierre; la limpieza no cuenta al final del día', async () => {
    const date = futureWorkingDate(); // lun–sáb 08:00–20:00, cada 30 min
    const list = await starts(date, 250, 210);
    expect(list[0]).toBe('08:00');
    expect(list).toContain('15:30'); // 15:30 + 4 h 10 = 19:40
    expect(list).not.toContain('16:00'); // 16:00 + 4 h 10 = 20:10 > cierre
    const softGel = await starts(date, 180);
    expect(softGel[softGel.length - 1]).toBe('17:00'); // 17:00 + 3 h = 20:00 (sin sumar la limpieza)
  });

  it('se respeta la limpieza entre clientas y endAt = inicio + máx + limpieza', async () => {
    const date = futureWorkingDate();
    const res = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '14:00'), [{ serviceId: f.softGel, length: 'M' }]));
    expect(res.status).toBe(201);
    expect(res.body.data.endAt).toBe(at(date, '17:15')); // 14:00 + 180 + 15
    expect([res.body.data.durationMinMin, res.body.data.durationMaxMin, res.body.data.durationMin]).toEqual([150, 180, 180]);

    const ped = await starts(date, 70, 60); // pedicure: [h, h + 70 + 15) no puede tocar [14:00, 17:15)
    expect(ped).toContain('12:30'); // 12:30 + 85 = 13:55
    expect(ped).not.toContain('13:00'); // 13:00 + 85 = 14:25
    expect(ped).not.toContain('17:00'); // dentro de la limpieza de la otra cita
    expect(ped).toContain('17:30');
  });

  it('crear cita: devuelve items, paymentDeadline y columnas de compatibilidad', async () => {
    const date = futureWorkingDate();
    const before = Date.now();
    const res = await request(app)
      .post(`${API}/appointments`)
      .send(cartBody(at(date, '09:00'), [{ serviceId: f.softGel, length: 'L', effectIds: [f.effectId] }, { serviceId: f.pedicure }]));
    expect(res.status).toBe(201);
    const a = res.body.data;
    expect(a.status).toBe('PENDING_PAYMENT');
    expect(a.items).toHaveLength(2);
    expect(a.serviceName).toBe('Soft Gel Prueba + Pedicure');
    expect(a.serviceId).toBe(f.softGel);
    expect(a.length).toBe('L');
    expect(a.priceTotal).toBe(a.items[0].price + a.items[1].price);
    const deadline = new Date(a.paymentDeadline).getTime();
    expect(deadline).toBeGreaterThanOrEqual(before + 15 * 60_000 - 1000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 15 * 60_000 + 1000);
    expect(await db().appointmentItem.count({ where: { appointmentId: a.id } })).toBe(2);
  });

  it('validaciones: más de 3, repetidos, sin largo en manos → 422; el largo en pies se ignora', async () => {
    const date = futureWorkingDate();
    const services = (await request(app).get(`${API}/catalog/services`)).body.data as Array<{ id: string }>;
    const four = services.slice(0, 4).map((s) => ({ serviceId: s.id, length: 'M' }));
    expect((await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), four))).status).toBe(422);
    const dup = [{ serviceId: f.softGel, length: 'M' }, { serviceId: f.softGel, length: 'S' }];
    expect((await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), dup))).status).toBe(422);
    expect((await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), [{ serviceId: f.softGel }]))).status).toBe(422);
    const feet = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), [{ serviceId: f.pedicure, length: 'XL' }]));
    expect(feet.status).toBe(201);
    expect(feet.body.data.items[0].length).toBeNull();
    // Hora fuera de la grilla (08:10) o del horario → 422
    expect((await request(app).post(`${API}/appointments`).send(cartBody(at(date, '12:10'), [{ serviceId: f.pedicure }]))).status).toBe(422);
    expect((await request(app).post(`${API}/appointments`).send(cartBody(at(date, '19:30'), [{ serviceId: f.pedicure }]))).status).toBe(422);
  });

  it('reserva simultánea del mismo horario: 1 cita y 19 × 409 "Ese horario acaba de ocuparse"', async () => {
    const date = futureWorkingDate();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app)
          .post(`${API}/appointments`)
          .send(cartBody(at(date, '10:00'), [{ serviceId: f.pedicure }], { clientEmail: `c${i}@test.com` })),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const conflicts = results.filter((r) => r.status === 409);
    expect(conflicts).toHaveLength(19);
    expect(conflicts.every((r) => r.body.error.message === 'Ese horario acaba de ocuparse, elige otro.')).toBe(true);
    // Un horario que se cruza parcialmente también choca
    const partial = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '11:00'), [{ serviceId: f.pedicure }]));
    expect(partial.status).toBe(409);
  });

  it('sin comprobante expira según paymentWindowMin y libera el horario; subirlo tarde → 409', async () => {
    await request(app).put(`${API}/studio-config`).set(bearer(f.admin.token)).send({ paymentWindowMin: 10 });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    const date = futureWorkingDate();
    const created = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), [{ serviceId: f.pedicure }]));
    expect(created.status).toBe(201);
    expect(await starts(date, 70, 60)).not.toContain('08:00');

    vi.setSystemTime(new Date(Date.now() + 9 * 60_000)); // aún dentro del plazo
    expect((await request(app).get(`${API}/appointments/${created.body.data.id}`).set(withToken(created))).body.data.status).toBe('PENDING_PAYMENT');

    vi.setSystemTime(new Date(Date.now() + 2 * 60_000)); // 11 min: vencido
    const get = await request(app).get(`${API}/appointments/${created.body.data.id}`).set(withToken(created));
    expect(get.body.data.status).toBe('EXPIRED');
    expect(await starts(date, 70, 60)).toContain('08:00');
    const late = await request(app)
      .post(`${API}/appointments/${created.body.data.id}/voucher`)
      .set(withToken(created))
      .send({ voucherData: FAKE_VOUCHER });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('APPOINTMENT_EXPIRED');
  });

  it('rechazar libera el horario al instante; aprobar lo mantiene bloqueado', async () => {
    const mani = await loginManicurist();
    const date = futureWorkingDate();
    const a = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '08:00'), [{ serviceId: f.pedicure }], { voucherData: FAKE_VOUCHER }));
    const b = await request(app).post(`${API}/appointments`).send(cartBody(at(date, '14:00'), [{ serviceId: f.pedicure }], { voucherData: FAKE_VOUCHER }));
    expect([a.status, b.status]).toEqual([201, 201]);

    await request(app).post(`${API}/appointments/${a.body.data.id}/approve`).set(bearer(mani.token));
    await request(app).post(`${API}/appointments/${b.body.data.id}/reject`).set(bearer(mani.token));
    const list = await starts(date, 70, 60);
    expect(list).not.toContain('08:00'); // aprobada: sigue ocupada
    expect(list).toContain('14:00'); // rechazada: libre
  });

  it('ubicación: oculta antes del comprobante, visible después, oculta si se rechaza', async () => {
    await request(app)
      .put(`${API}/studio-config`)
      .set(bearer(f.admin.token))
      .send({ exactAddress: 'Calle Secreta 1', arrivalReference: 'Portón café', mapsUrl: 'https://maps.example.com/s' });
    const ana = await registerClient('ana.carrito@test.com');
    const date = futureWorkingDate();
    const created = await request(app)
      .post(`${API}/appointments`)
      .set(bearer(ana.token))
      .send(cartBody(at(date, '08:00'), [{ serviceId: f.pedicure }], { clientEmail: 'ana.carrito@test.com' }));
    expect(created.status).toBe(201);
    expect(created.body.data).not.toHaveProperty('salonLocation');
    let mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0]).not.toHaveProperty('salonLocation');

    const up = await request(app)
      .post(`${API}/appointments/${created.body.data.id}/voucher`)
      .set(bearer(ana.token))
      .send({ voucherData: FAKE_VOUCHER });
    expect(up.status).toBe(200);
    expect(up.body.data.salonLocation.exactAddress).toBe('Calle Secreta 1');
    mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0].salonLocation.mapsUrl).toBe('https://maps.example.com/s');

    const mani = await loginManicurist();
    await request(app).post(`${API}/appointments/${created.body.data.id}/reject`).set(bearer(mani.token));
    mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0].status).toBe('CANCELLED');
    expect(mine.body.data[0]).not.toHaveProperty('salonLocation');
  });

  it('coordenadas del local: validación, ocultas al público y reveladas con la misma regla', async () => {
    const put = (body: Record<string, unknown>) =>
      request(app).put(`${API}/studio-config`).set(bearer(f.admin.token)).send(body);

    expect((await put({ salonLat: 91, salonLng: -79.9 })).status).toBe(422);
    expect((await put({ salonLat: -2.17, salonLng: 181 })).status).toBe(422);
    expect((await put({ salonLat: -2.17 })).status).toBe(422); // van juntas
    expect((await put({ salonLat: '-2.17', salonLng: '-79.9' })).status).toBe(422);

    // Sin dirección en texto: solo coordenadas (la dirección es opcional)
    const saved = await put({ salonLat: -2.170998, salonLng: -79.922359, exactAddress: '', arrivalReference: '' });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ salonLat: -2.170998, salonLng: -79.922359, exactAddress: '' });
    const row = await db().studioConfig.findUniqueOrThrow({ where: { id: 1 } });
    expect(row.salonLat).toBeCloseTo(-2.170998, 6);

    // Público y clienta: nunca ven las coordenadas en la configuración
    const pub = await request(app).get(`${API}/studio-config`);
    expect(pub.body.data).not.toHaveProperty('salonLat');
    expect(pub.body.data).not.toHaveProperty('salonLng');
    const ana = await registerClient('ana.coords@test.com');
    const asClient = await request(app).get(`${API}/studio-config`).set(bearer(ana.token));
    expect(asClient.body.data).not.toHaveProperty('salonLat');
    const mani = await loginManicurist();
    const asStaff = await request(app).get(`${API}/studio-config`).set(bearer(mani.token));
    expect(asStaff.body.data.salonLng).toBe(-79.922359);

    const date = futureWorkingDate();
    const created = await request(app)
      .post(`${API}/appointments`)
      .set(bearer(ana.token))
      .send(cartBody(at(date, '08:00'), [{ serviceId: f.pedicure }], { clientEmail: 'ana.coords@test.com' }));
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body.data)).not.toContain('-79.922359');
    const id = created.body.data.id as string;
    const before = await request(app).get(`${API}/appointments/${id}`).set(bearer(ana.token));
    expect(before.body.data).not.toHaveProperty('salonLocation');

    const up = await request(app).post(`${API}/appointments/${id}/voucher`).set(bearer(ana.token)).send({ voucherData: FAKE_VOUCHER });
    expect(up.status).toBe(200);
    expect(up.body.data.salonLocation).toMatchObject({ lat: -2.170998, lng: -79.922359, exactAddress: '' });
    const mine = await request(app).get(`${API}/my-appointments`).set(bearer(ana.token));
    expect(mine.body.data[0].salonLocation.lat).toBe(-2.170998);

    // Borrar las coordenadas: las dos en null
    const cleared = await put({ salonLat: null, salonLng: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ salonLat: null, salonLng: null });
    const after = await request(app).get(`${API}/appointments/${id}`).set(bearer(ana.token));
    expect(after.body.data.salonLocation).toEqual({ exactAddress: '', arrivalReference: '', mapsUrl: '' });
  });

  it('citas viejas (un servicio, turno fijo, sin items en la BD) siguen apareciendo bien', async () => {
    const svc = await db().catalogService.findFirstOrThrow({ where: { name: 'Manicura Clásica' } });
    const date = futureWorkingDate();
    const old = await db().appointment.create({
      data: {
        clientName: 'Antigua', clientPhone: '+593900000000', clientEmail: 'antigua@test.com',
        serviceId: svc.id, serviceName: svc.name, length: 'M', effectIds: [], includeRemoval: false,
        startAt: new Date(at(date, '08:00')), endAt: new Date(at(date, '11:00')), durationMin: 50, priceTotal: 10,
      },
    });
    const mani = await loginManicurist();
    const list = await request(app).get(`${API}/appointments`).query({ date }).set(bearer(mani.token));
    const a = list.body.data.find((x: { id: string }) => x.id === old.id);
    expect(a.items).toEqual([
      expect.objectContaining({ serviceId: svc.id, serviceName: 'Manicura Clásica', length: 'M', price: 10, durationMinMin: 50, durationMaxMin: 50 }),
    ]);
    expect([a.durationMinMin, a.durationMaxMin, a.paymentDeadline]).toEqual([50, 50, null]);
    // Su turno completo sigue ocupado para la agenda nueva
    expect(await starts(date, 70, 60)).not.toContain('09:00');
    // Y la disponibilidad por turnos (web) sigue igual
    const legacy = await request(app).get(`${API}/availability`).query({ date });
    expect(legacy.body.data.blocks.find((b: { start: string }) => b.start === '08:00').available).toBe(false);
  });

  it('el resumen de caja cuadra con citas de varios servicios', async () => {
    const mani = await loginManicurist();
    const date = futureWorkingDate();
    const created = await request(app)
      .post(`${API}/appointments`)
      .send(cartBody(at(date, '08:00'), [{ serviceId: f.softGel, length: 'S' }, { serviceId: f.pedicure }], { voucherData: FAKE_VOUCHER }));
    const id = created.body.data.id;
    await request(app).post(`${API}/appointments/${id}/approve`).set(bearer(mani.token));
    await request(app).patch(`${API}/appointments/${id}/complete`).set(bearer(mani.token)).send({});
    const rep = await request(app).get(`${API}/reports/cash`).query({ from: date, to: date }).set(bearer(f.admin.token));
    expect(rep.status).toBe(200);
    expect(rep.body.data.deposits).toEqual({ total: 5, count: 1 });
    expect(rep.body.data.completedServices).toEqual({ total: created.body.data.priceTotal, count: 1 });
  });

  it('configuración: valida los campos nuevos y un cambio solo de días actualiza el horario', async () => {
    const put = (body: object) => request(app).put(`${API}/studio-config`).set(bearer(f.admin.token)).send(body);
    expect((await put({ slotIntervalMin: 20 })).status).toBe(422);
    expect((await put({ paymentWindowMin: 45 })).status).toBe(422);
    expect((await put({ bufferMin: -5 })).status).toBe(422);
    expect((await put({ openingHours: [{ day: 1, open: '20:00', close: '08:00' }] })).status).toBe(422);
    expect((await put({ openingHours: [{ day: 1, open: '08:00', close: '12:00' }, { day: 1, open: '09:00', close: '10:00' }] })).status).toBe(422);

    const ok = await put({ openingHours: [{ day: 1, open: '09:00', close: '13:00' }, { day: 2, open: '10:00', close: '18:00' }], slotIntervalMin: 60, bufferMin: 0 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.workingDays).toEqual([1, 2]);

    // App/web viejas: solo días → se conserva el horario del lunes y el miércoles toma el del primer día
    const legacy = await put({ workingDays: [1, 3] });
    expect(legacy.body.data.openingHours).toEqual([
      { day: 1, open: '09:00', close: '13:00' },
      { day: 3, open: '09:00', close: '13:00' },
    ]);
  });

  it('servicios: rango de duración validado; un cliente viejo que manda baseDurationMin fija mínimo = máximo', async () => {
    const put = (body: object) => request(app).put(`${API}/catalog/services/${f.softGel}`).set(bearer(f.admin.token)).send(body);
    expect((await put({ durationMinMin: 200, durationMaxMin: 100 })).status).toBe(422);
    expect((await put({ durationMinMin: 200 })).status).toBe(422); // 200 > máximo guardado (180)
    const range = await put({ durationMinMin: 120, durationMaxMin: 160, area: 'HANDS' });
    expect([range.body.data.durationMinMin, range.body.data.durationMaxMin, range.body.data.baseDurationMin]).toEqual([120, 160, 160]);
    const legacy = await put({ baseDurationMin: 90 });
    expect([legacy.body.data.durationMinMin, legacy.body.data.durationMaxMin]).toEqual([90, 90]);
  });
});

/**
 * P3 — Catálogo y configuración del estudio sobre PostgreSQL.
 * Borrado lógico con historial (RN-14), orden estable, semillas que no "resucitan" datos,
 * y guardado concurrente de la configuración sin pérdida de cambios.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  bearer,
  book,
  catalogFixture,
  futureWorkingDate,
  loginAdmin,
  registerClient,
  resetData,
} from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { seedAll, seedStudioConfig } from '../../src/db/seed.js';
import { studioConfigRepo } from '../../src/repositories/studioConfig.repo.js';
import { env } from '../../src/config/env.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

describe('P3: catálogo en PostgreSQL', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('el catálogo conserva el orden de alta (sort_order), como antes en memoria', async () => {
    const services = (await request(app).get(`${API}/catalog/services`)).body.data.map((s: { name: string }) => s.name);
    expect(services).toEqual([
      'Manicura Clásica',
      'Manicura Semipermanente',
      'Acrílicas Naturales',
      'Acrílicas con Diseño',
      'Soft Gel Corto',
      'Soft Gel Largo',
      'Nail Art Minimalista',
      'Nail Art Premium',
      'Pedicure', // carrito: servicio de pies sembrado al final
    ]);
    const lengths = (await request(app).get(`${API}/catalog/lengths`)).body.data.map((l: { code: string }) => l.code);
    expect(lengths).toEqual(['S', 'M', 'L', 'XL']);
    const admin = await loginAdmin();
    const created = await request(app)
      .post(`${API}/catalog/services`)
      .set(bearer(admin.token))
      .send({ name: 'Último', category: 'NAIL_ART', basePrice: 1, baseDurationMin: 15 });
    const after = (await request(app).get(`${API}/catalog/services`)).body.data;
    expect(after[after.length - 1].id).toBe(created.body.data.id);
  });

  it('dinero con decimales viaja como número (Decimal(10,2) -> number)', async () => {
    const admin = await loginAdmin();
    const res = await request(app)
      .post(`${API}/catalog/services`)
      .set(bearer(admin.token))
      .send({ name: 'Con centavos', category: 'SOFT_GEL', basePrice: 12.75, baseDurationMin: 60, removalPrice: 2.5 });
    expect(res.status).toBe(201);
    expect(res.body.data.basePrice).toBe(12.75);
    const quote = await request(app).post(`${API}/quote`).send({ serviceId: res.body.data.id, length: 'S', includeRemoval: true });
    expect(quote.body.data.priceTotal).toBe(15.25);
  });

  it('RN-14: servicio borrado desaparece del catálogo y del cotizador, pero el historial lo conserva', async () => {
    const admin = await loginAdmin();
    const client = await registerClient('hist@test.com');
    const fixture = await catalogFixture();
    const booked = await book(futureWorkingDate(), { clientId: client.user.id }, client);
    expect(booked.res.status).toBe(201);

    const del = await request(app).delete(`${API}/catalog/services/${fixture.serviceId}`).set(bearer(admin.token));
    expect(del.status).toBe(200);
    expect((await request(app).delete(`${API}/catalog/services/${fixture.serviceId}`).set(bearer(admin.token))).status).toBe(404);

    const list = (await request(app).get(`${API}/catalog/services?includeInactive=true`)).body.data;
    expect(list.map((s: { id: string }) => s.id)).not.toContain(fixture.serviceId);

    const quote = await request(app).post(`${API}/quote`).send({ serviceId: fixture.serviceId, length: 'M' });
    expect(quote.status).toBe(404);

    const again = await book(futureWorkingDate(5));
    expect(again.res.status).toBe(201); // usa otro servicio: catalogFixture toma el primero vigente

    const row = await getPrisma().catalogService.findUniqueOrThrow({ where: { id: fixture.serviceId } });
    expect(row.deletedAt).not.toBeNull();

    const clients = await request(app).get(`${API}/admin/clients`).set(bearer(admin.token));
    const hist = clients.body.data.find((c: { id: string }) => c.id === client.user.id).history[0];
    expect(hist.serviceName).toBe('Manicura Clásica');
  });

  it('RN-14: efecto borrado no se cotiza, pero el historial sigue mostrando su nombre', async () => {
    const admin = await loginAdmin();
    const client = await registerClient('efecto@test.com');
    const fixture = await catalogFixture();
    await book(futureWorkingDate(), { clientId: client.user.id }, client);
    const effectId = fixture.effectIds[0];

    expect((await request(app).delete(`${API}/catalog/effects/${effectId}`).set(bearer(admin.token))).status).toBe(200);
    const quote = await request(app).post(`${API}/quote`).send({ serviceId: fixture.serviceId, length: 'M', effectIds: [effectId] });
    expect(quote.status).toBe(422);

    const clients = await request(app).get(`${API}/admin/clients`).set(bearer(admin.token));
    const hist = clients.body.data.find((c: { id: string }) => c.id === client.user.id).history[0];
    expect(hist.addons).toEqual(['Efecto Mate']);
    expect(hist.lengthName).toBe('Mediano');
  });

  it('largos: borrado físico; se puede volver a crear el código, pero no duplicarlo (409)', async () => {
    const admin = await loginAdmin();
    const lengths = (await request(app).get(`${API}/catalog/lengths`)).body.data;
    const xl = lengths.find((l: { code: string }) => l.code === 'XL');
    const body = { code: 'XL', label: 'XL nuevo', priceModifier: 7, durationModifier: 35 };

    const dup = await request(app).post(`${API}/catalog/lengths`).set(bearer(admin.token)).send(body);
    expect(dup.status).toBe(409);

    expect((await request(app).delete(`${API}/catalog/lengths/${xl.id}`).set(bearer(admin.token))).status).toBe(200);
    const recreated = await request(app).post(`${API}/catalog/lengths`).set(bearer(admin.token)).send(body);
    expect(recreated.status).toBe(201);
    expect(recreated.body.data.priceModifier).toBe(7);
  });

  it('RN-01: ids inválidos en escrituras del catálogo → 404, nunca 500', async () => {
    const admin = await loginAdmin();
    for (const kind of ['services', 'effects', 'lengths']) {
      expect((await request(app).put(`${API}/catalog/${kind}/abc`).set(bearer(admin.token)).send({ active: false })).status).toBe(404);
      expect((await request(app).delete(`${API}/catalog/${kind}/abc`).set(bearer(admin.token))).status).toBe(404);
    }
    expect((await request(app).post(`${API}/quote`).send({ serviceId: 'abc', length: 'M' })).status).toBe(404);
  });

  it('las semillas no resucitan lo que la administradora borró', async () => {
    const admin = await loginAdmin();
    const fixture = await catalogFixture();
    await request(app).delete(`${API}/catalog/services/${fixture.serviceId}`).set(bearer(admin.token));
    const seeded = await seedAll();
    expect(seeded).toEqual({ users: 0, services: 0, effects: 0, lengths: 0, studioConfig: false });
    const ids = (await request(app).get(`${API}/catalog/services`)).body.data.map((s: { id: string }) => s.id);
    expect(ids).not.toContain(fixture.serviceId);
  });
});

describe('P3: configuración del estudio en PostgreSQL', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('jsonb y Decimal sobreviven el viaje a la BD (bloqueos, turnos, cuentas, depósito)', async () => {
    const admin = await loginAdmin();
    const patch = {
      depositAmount: 7.5,
      blockedSlots: [{ date: '2027-01-05', startTime: '11:00' }],
      blockedDates: ['2027-01-06'],
      workingDays: [1, 2, 3],
      accounts: [{ bankName: 'Banco X', accountType: 'Corriente', accountNumber: '999', accountHolder: 'Nb Nails', active: true }],
    };
    const put = await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send(patch);
    expect(put.status).toBe(200);
    const get = (await request(app).get(`${API}/studio-config`).set(bearer(admin.token))).body.data;
    expect(get.depositAmount).toBe(7.5);
    expect(get.blockedSlots).toEqual(patch.blockedSlots);
    expect(get.blockedDates).toEqual(patch.blockedDates);
    expect(get.workingDays).toEqual([1, 2, 3]);
    expect(get.accounts[0]).toEqual(expect.objectContaining({ bankName: 'Banco X', accountNumber: '999', id: 'acc-1' }));
    expect(get.bankName).toBe('Banco X'); // campos legacy reflejan la cuenta principal (normalizeStudioConfig)
  });

  /*
   * Sin `SELECT ... FOR UPDATE`, cada guardado lee la fila vieja y la sobrescribe completa:
   * el último en escribir borra los cambios de los demás. Se llama al repositorio en paralelo
   * (por HTTP las peticiones quedan casi en serie y la carrera no se ve).
   */
  it('guardados simultáneos de campos distintos: ninguno se pierde', async () => {
    const patches = [
      { brandName: 'Marca A' },
      { homeWelcomeTitle: 'Título B' },
      { contactInfo: 'Contacto C' },
      { exactAddress: 'Dirección D' },
      { punctualityPolicy: 'Política E' },
    ];
    await Promise.all(patches.map((p) => studioConfigRepo.update(p)));
    const cfg = await studioConfigRepo.get();
    expect(cfg).toEqual(expect.objectContaining(Object.assign({}, ...patches)));
  });

  it('producción: la configuración se siembra SIN la cuenta bancaria de demostración', async () => {
    await getPrisma().studioConfig.deleteMany({});
    const original = env.nodeEnv;
    (env as { nodeEnv: string }).nodeEnv = 'production';
    try {
      expect(await seedStudioConfig()).toBe(true);
    } finally {
      (env as { nodeEnv: string }).nodeEnv = original;
    }
    const cfg = await studioConfigRepo.get();
    expect(cfg.accounts).toEqual([]);
    expect(cfg.accountNumber).toBe('');
    expect(cfg.depositAmount).toBe(5);
    expect(cfg.shifts).toHaveLength(4);
  });

  it('desarrollo/pruebas: la configuración sembrada trae la cuenta de demostración', async () => {
    const cfg = await studioConfigRepo.get();
    expect(cfg.accounts).toHaveLength(1);
    expect(cfg.accounts[0].bankName).toBe('Banco Pichincha');
  });

  it('una sola fila: el CHECK de la BD rechaza una segunda configuración', async () => {
    await expect(getPrisma().studioConfig.create({ data: { id: 2 } })).rejects.toThrow();
    expect(await getPrisma().studioConfig.count()).toBe(1);
  });
});

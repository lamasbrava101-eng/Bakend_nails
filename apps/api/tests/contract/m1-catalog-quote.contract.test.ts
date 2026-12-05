/**
 * Contrato M1 — Catálogo y cotizador (RF-03).
 * Red de seguridad del Módulo 5 (P0): debe pasar igual antes y después de migrar a PostgreSQL.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, API, bearer, catalogFixture, loginManicurist, resetData } from '../helpers.js';

describe('Contrato M1: catálogo y cotizador', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('lista servicios activos con precios numéricos', async () => {
    const res = await request(app).get(`${API}/catalog/services`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const s of res.body.data) {
      expect(s).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          name: expect.any(String),
          category: expect.stringMatching(/^(ACRYLIC|SOFT_GEL|SEMI_PERMANENT|NAIL_ART)$/),
          basePrice: expect.any(Number),
          baseDurationMin: expect.any(Number),
          active: true,
        }),
      );
      expect(s).toHaveProperty('imageUrl');
    }
  });

  it('lista los cuatro largos de uña y efectos con precio/duración numéricos', async () => {
    const lengths = await request(app).get(`${API}/catalog/lengths`);
    expect(lengths.status).toBe(200);
    expect(lengths.body.data.map((l: { code: string }) => l.code).sort()).toEqual(['L', 'M', 'S', 'XL']);
    for (const l of lengths.body.data) {
      expect(typeof l.priceModifier).toBe('number');
      expect(typeof l.durationModifier).toBe('number');
    }

    const effects = await request(app).get(`${API}/catalog/effects`);
    expect(effects.status).toBe(200);
    for (const e of effects.body.data) {
      expect(e.type).toMatch(/^(EFFECT|REMOVAL)$/);
      expect(typeof e.price).toBe('number');
      expect(typeof e.durationMin).toBe('number');
    }
  });

  it('cotiza: total = base + largo + efectos, con desglose', async () => {
    const fixture = await catalogFixture();
    const services = (await request(app).get(`${API}/catalog/services`)).body.data;
    const lengths = (await request(app).get(`${API}/catalog/lengths`)).body.data;
    const effects = (await request(app).get(`${API}/catalog/effects`)).body.data;
    const service = services.find((s: { id: string }) => s.id === fixture.serviceId);
    const lengthM = lengths.find((l: { code: string }) => l.code === 'M');
    const effect = effects.find((e: { id: string }) => e.id === fixture.effectIds[0]);

    const res = await request(app)
      .post(`${API}/quote`)
      .send({ serviceId: fixture.serviceId, length: 'M', effectIds: fixture.effectIds, includeRemoval: false });
    expect(res.status).toBe(200);
    expect(res.body.data.priceTotal).toBe(service.basePrice + lengthM.priceModifier + effect.price);
    // Regla del carrito (aprobada): solo el servicio suma tiempo; largo y efectos solo suman precio
    expect(res.body.data.durationMin).toBe(service.durationMaxMin);
    expect(res.body.data.durationMinMin).toBe(service.durationMinMin);
    expect(res.body.data.durationMaxMin).toBe(service.durationMaxMin);
    expect(res.body.data.breakdown).toEqual({
      base: service.basePrice,
      length: lengthM.priceModifier,
      effects: effect.price,
      removal: 0,
    });
  });

  it('cotiza con retiro previo: suma precio pero no duración', async () => {
    const fixture = await catalogFixture();
    const body = { serviceId: fixture.serviceId, length: 'S', effectIds: [] };
    const without = await request(app).post(`${API}/quote`).send({ ...body, includeRemoval: false });
    const withRemoval = await request(app).post(`${API}/quote`).send({ ...body, includeRemoval: true });
    expect(withRemoval.status).toBe(200);
    expect(withRemoval.body.data.breakdown.removal).toBeGreaterThan(0);
    expect(withRemoval.body.data.priceTotal).toBe(without.body.data.priceTotal + withRemoval.body.data.breakdown.removal);
    // Regla del carrito (aprobada): el retiro solo suma precio
    expect(withRemoval.body.data.durationMin).toBe(without.body.data.durationMin);
  });

  it('/catalog/quote responde igual que /quote', async () => {
    const fixture = await catalogFixture();
    const body = { serviceId: fixture.serviceId, length: 'L', effectIds: fixture.effectIds, includeRemoval: true };
    const a = await request(app).post(`${API}/quote`).send(body);
    const b = await request(app).post(`${API}/catalog/quote`).send(body);
    expect(b.status).toBe(200);
    expect(b.body.data).toEqual(a.body.data);
  });

  it('errores del cotizador: servicio inexistente 404, efecto inválido 422, campo extra 422', async () => {
    const fixture = await catalogFixture();
    const missing = await request(app).post(`${API}/quote`).send({ serviceId: 'no-existe', length: 'M' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const badEffect = await request(app)
      .post(`${API}/quote`)
      .send({ serviceId: fixture.serviceId, length: 'M', effectIds: ['no-existe'] });
    expect(badEffect.status).toBe(422);
    expect(badEffect.body.error.code).toBe('VALIDATION_ERROR');

    const extra = await request(app).post(`${API}/quote`).send({ serviceId: fixture.serviceId, length: 'M', foo: 1 });
    expect(extra.status).toBe(422);
  });

  it('solo ADMIN gestiona el catálogo: manicurista 403, sin sesión 401', async () => {
    const body = { name: 'X', category: 'NAIL_ART', basePrice: 10, baseDurationMin: 60 };
    const anon = await request(app).post(`${API}/catalog/services`).send(body);
    expect(anon.status).toBe(401);
    const mani = await loginManicurist();
    const res = await request(app).post(`${API}/catalog/services`).set(bearer(mani.token)).send(body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

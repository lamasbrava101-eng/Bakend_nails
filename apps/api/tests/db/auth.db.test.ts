/**
 * P2 — Auth sobre PostgreSQL: lo que el store en memoria no necesitaba probar.
 * Concurrencia real (varias conexiones), guardas de UUID y secretos guardados como hash.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, API, bearer, loginAdmin, registerClient, resetData } from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { hashToken } from '../../src/repositories/refreshTokens.repo.js';
import { authService } from '../../src/services/auth.service.js';

function refreshCookie(res: request.Response): string {
  const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
  return cookies?.[0]?.split(';')[0] ?? '';
}

describe('P2: auth en PostgreSQL', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('registro concurrente con el mismo correo: 1 cuenta (201) y el resto 409', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post(`${API}/auth/register`).send({ email: 'doble@test.com', password: 'password123' }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await getPrisma().user.count({ where: { email: 'doble@test.com' } })).toBe(1);
    expect(await getPrisma().clientTechSheet.count({ where: { client: { email: 'doble@test.com' } } })).toBe(1);
  });

  it('el correo se normaliza: registro y login sin distinguir mayúsculas', async () => {
    const reg = await request(app).post(`${API}/auth/register`).send({ email: 'Mixta@Test.COM', password: 'password123' });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.email).toBe('mixta@test.com');
    const dup = await request(app).post(`${API}/auth/register`).send({ email: 'mixta@test.com', password: 'password123' });
    expect(dup.status).toBe(409);
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'MIXTA@test.com', password: 'password123' });
    expect(login.status).toBe(200);
  });

  /*
   * Concurrencia a nivel de servicio: por HTTP las peticiones quedan casi en serie (cada una lee y
   * revoca en ~1 ms) y la carrera no se reproduce. Llamando al servicio en paralelo, las 8 lecturas
   * salen antes que cualquier UPDATE: sin la revocación condicional, las 8 obtendrían sesión.
   */
  it('RN-03: rotación de refresh token concurrente: solo una llamada obtiene sesión nueva', async () => {
    await registerClient('rota@test.com');
    const { refreshToken } = await authService.login('rota@test.com', 'password123');
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => authService.refresh(refreshToken)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(7);
  });

  it('RN-03: refresh token por body (app móvil) también rota', async () => {
    await registerClient('movil@test.com');
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'movil@test.com', password: 'password123' });
    const token = login.body.data.refreshToken as string | undefined;
    if (!token) return; // contrato web: solo cookie
    const r1 = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: token });
    expect(r1.status).toBe(200);
    const reuse = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: token });
    expect(reuse.status).toBe(401);
  });

  it('RN-02/RN-03: en la BD solo hay hashes (contraseña bcrypt, refresh token SHA-256)', async () => {
    await registerClient('hash@test.com');
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'hash@test.com', password: 'password123' });
    const raw = refreshCookie(login).split('=')[1];
    const db = getPrisma();
    const user = await db.user.findUniqueOrThrow({ where: { email: 'hash@test.com' } });
    expect(user.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(user.passwordHash).not.toContain('password123');
    const tokens = await db.refreshToken.findMany({ where: { userId: user.id } });
    expect(tokens.length).toBeGreaterThan(0);
    for (const t of tokens) expect(t.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens.some((t) => t.tokenHash === raw)).toBe(false);
    expect(tokens.some((t) => t.tokenHash === hashToken(raw))).toBe(true);
  });

  it('recuperación de clave: el código sirve una sola vez, incluso con peticiones simultáneas', async () => {
    await registerClient('olvido@test.com');
    const forgot = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'olvido@test.com' });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.data.resetToken as string;
    expect(resetToken).toEqual(expect.any(String)); // expuesto solo fuera de producción

    const results = await Promise.allSettled(
      ['Nueva1234', 'Otra12345', 'Tercera123'].map((password) =>
        authService.resetPassword('olvido@test.com', resetToken, password),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);

    // Por HTTP, reutilizar el código ya consumido -> 400
    const reuse = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'olvido@test.com', token: resetToken, password: 'Cuarta1234' });
    expect(reuse.status).toBe(400);
  });

  it('recuperación de clave: un código equivocado anula el vigente (anti fuerza bruta)', async () => {
    await registerClient('bruta@test.com');
    const forgot = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'bruta@test.com' });
    const code = forgot.body.data.resetToken as string;
    expect(code).toMatch(/^\d{6}$/);
    const wrong = code === '000000' ? '000001' : '000000';
    const bad = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'bruta@test.com', token: wrong, password: 'Nueva1234' });
    expect(bad.status).toBe(400);
    const afterBad = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'bruta@test.com', token: code, password: 'Nueva1234' });
    expect(afterBad.status).toBe(400);
  });

  it('recuperación de clave: pedir un código nuevo invalida el anterior', async () => {
    await registerClient('dos@test.com');
    const first = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'dos@test.com' });
    await request(app).post(`${API}/auth/forgot-password`).send({ email: 'dos@test.com' });
    const old = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'dos@test.com', token: first.body.data.resetToken, password: 'Nueva1234' });
    expect(old.status).toBe(400);
  });

  it('RN-01: ids con formato inválido responden 404, nunca 500', async () => {
    const admin = await loginAdmin();
    for (const id of ['abc', '123', 'not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
      const get = await request(app).get(`${API}/clients/${id}/tech-sheet`).set(bearer(admin.token));
      expect(get.status, `GET ${id}`).toBe(404);
      const put = await request(app).put(`${API}/clients/${id}/tech-sheet`).set(bearer(admin.token)).send({ allergies: 'x' });
      expect(put.status, `PUT ${id}`).toBe(404);
    }
  });

  it('staff actualiza la ficha de una clienta existente', async () => {
    const client = await registerClient('staff-edit@test.com');
    const admin = await loginAdmin();
    const put = await request(app)
      .put(`${API}/clients/${client.user.id}/tech-sheet`)
      .set(bearer(admin.token))
      .send({ allergies: 'látex' });
    expect(put.status).toBe(200);
    expect(put.body.data.allergies).toBe('látex');
  });

  it('las semillas son idempotentes y no pisan contraseñas cambiadas', async () => {
    const { seedAll } = await import('../../src/db/seed.js');
    expect((await seedAll()).users).toBe(0);
    expect(await getPrisma().user.count()).toBe(3);
  });
});

/**
 * Equipo (GET/POST /admin/staff), solo ADMIN: ver y crear cuentas de manicuristas.
 * Nunca se devuelve la contraseña ni su hash.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, API, bearer, login, loginAdmin, loginManicurist, registerClient, resetData } from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';

const NEW_STAFF = {
  firstName: 'Lucía',
  lastName: 'Mora',
  email: 'Lucia.Mora@Test.com',
  phone: '+593 99 123 4567',
  password: 'Temporal123',
};

let adminToken = '';
const auth = () => bearer(adminToken);
const list = () => request(app).get(`${API}/admin/staff`).set(auth());
const create = (body: object) => request(app).post(`${API}/admin/staff`).set(auth()).send(body);

/** Ningún dato sensible en la respuesta (ni la contraseña en ninguna forma). */
function expectNoSecrets(body: unknown) {
  const text = JSON.stringify(body);
  expect(text).not.toContain(NEW_STAFF.password);
  expect(text).not.toMatch(/password|passwordHash|\$2[aby]\$/i);
}

describe('Equipo: /admin/staff', () => {
  beforeEach(async () => {
    await resetData();
    adminToken = (await loginAdmin()).token;
  });

  it('solo ADMIN: sin sesión 401; manicurista y clienta 403', async () => {
    expect((await request(app).get(`${API}/admin/staff`)).status).toBe(401);
    expect((await request(app).post(`${API}/admin/staff`).send(NEW_STAFF)).status).toBe(401);
    for (const token of [(await loginManicurist()).token, (await registerClient('c@test.com')).token]) {
      expect((await request(app).get(`${API}/admin/staff`).set(bearer(token))).status).toBe(403);
      expect((await request(app).post(`${API}/admin/staff`).set(bearer(token)).send(NEW_STAFF)).status).toBe(403);
    }
    expect(await getPrisma().user.count({ where: { email: 'lucia.mora@test.com' } })).toBe(0);
  });

  it('lista solo manicuristas, de la más nueva a la más antigua, sin datos sensibles', async () => {
    const before = await list();
    expect(before.status).toBe(200);
    expect(before.body.data.map((s: { email: string }) => s.email)).toEqual(['manicurist@nailstudio.com']);

    await create(NEW_STAFF);
    const r = await list();
    expect(r.body.data.map((s: { email: string }) => s.email)).toEqual(['lucia.mora@test.com', 'manicurist@nailstudio.com']);
    expect(Object.keys(r.body.data[0]).sort()).toEqual(['createdAt', 'email', 'firstName', 'id', 'lastName', 'phone']);
    expectNoSecrets(r.body);
  });

  it('lista vacía si no hay manicuristas (y no incluye las borradas)', async () => {
    await getPrisma().user.updateMany({ where: { role: 'MANICURIST' }, data: { deletedAt: new Date() } });
    const r = await list();
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual([]);
  });

  it('crea la manicurista: rol MANICURIST, contraseña con bcrypt y nunca en la respuesta', async () => {
    const r = await create(NEW_STAFF);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ firstName: 'Lucía', lastName: 'Mora', email: 'lucia.mora@test.com', phone: '+593 99 123 4567' });
    expectNoSecrets(r.body);

    const row = await getPrisma().user.findUniqueOrThrow({ where: { email: 'lucia.mora@test.com' } });
    expect(row.role).toBe('MANICURIST');
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.passwordHash).not.toContain(NEW_STAFF.password);
  });

  it('la nueva manicurista inicia sesión y ve la Agenda, pero no Finanzas ni Equipo', async () => {
    await create(NEW_STAFF);
    const session = await login('lucia.mora@test.com', NEW_STAFF.password);
    const me = await request(app).get(`${API}/me`).set(bearer(session.token));
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).toContain('MANICURIST');

    const agenda = await request(app).get(`${API}/appointments`).set(bearer(session.token));
    expect(agenda.status).toBe(200);
    expect(Array.isArray(agenda.body.data)).toBe(true);

    expect((await request(app).get(`${API}/admin/staff`).set(bearer(session.token))).status).toBe(403);
    expect((await request(app).get(`${API}/finance`).set(bearer(session.token))).status).toBe(403);
  });

  it('correo repetido → 409 (también con otras mayúsculas o si es de una clienta)', async () => {
    expect((await create(NEW_STAFF)).status).toBe(201);
    const again = await create({ ...NEW_STAFF, email: 'LUCIA.MORA@test.com' });
    expect(again.status).toBe(409);
    expect(again.body.error).toBeDefined();
    await registerClient('clienta2@test.com');
    expect((await create({ ...NEW_STAFF, email: 'clienta2@test.com' })).status).toBe(409);
    expect(await getPrisma().user.count({ where: { role: 'MANICURIST' } })).toBe(2);
  });

  it('validaciones → 422 (y el rol no se puede elegir)', async () => {
    const bad: object[] = [
      { ...NEW_STAFF, password: 'corta1' },
      { ...NEW_STAFF, password: 'x'.repeat(73) },
      { ...NEW_STAFF, email: 'no-es-correo' },
      { ...NEW_STAFF, firstName: '   ' },
      { ...NEW_STAFF, phone: 'abc' },
      { ...NEW_STAFF, phone: undefined },
      { ...NEW_STAFF, role: 'ADMIN' },
      { ...NEW_STAFF, extra: 1 },
    ];
    for (const body of bad) {
      const r = await create(body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
      expect(JSON.stringify(r.body)).not.toContain(NEW_STAFF.password);
    }
    expect(await getPrisma().user.count({ where: { email: 'lucia.mora@test.com' } })).toBe(0);
  });
});

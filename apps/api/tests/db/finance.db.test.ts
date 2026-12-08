/**
 * Finanzas (GET/POST/PATCH/DELETE /finance), solo ADMIN.
 * Ingresos = citas COMPLETED + clientas sin cita; egresos por categoría; balance; anticipos de CONFIRMED.
 * Días del estudio (America/Guayaquil, UTC-5); las citas cuentan por su inicio.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, API, bearer, loginAdmin, loginManicurist, registerClient, resetData } from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';

type Status = 'PENDING_PAYMENT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
const db = () => getPrisma();

/** Cita directa en la BD (lo que se prueba son los estados y montos, no el flujo de reserva). */
async function seedAppt(startIso: string, status: Status, priceTotal: number, depositAmount = 5, clientName = 'Ana') {
  const svc = await db().catalogService.findFirstOrThrow({ where: { deletedAt: null } });
  const startAt = new Date(startIso);
  return db().appointment.create({
    data: {
      clientName, clientPhone: '+593900000000', clientEmail: 'f@test.com',
      serviceId: svc.id, serviceName: svc.name, length: 'M',
      startAt, endAt: new Date(startAt.getTime() + 3 * 3600_000), durationMin: 60,
      priceTotal, depositAmount, status,
    },
  });
}

let adminToken = '';
const auth = () => bearer(adminToken);
const summary = (query: string) => request(app).get(`${API}/finance${query}`).set(auth());
const create = (body: object) => request(app).post(`${API}/finance`).set(auth()).send(body);

describe('Finanzas: /finance', () => {
  beforeEach(async () => {
    await resetData();
    adminToken = (await loginAdmin()).token;
  });

  it('solo ADMIN: sin sesión 401; manicurista y clienta 403 (en las cuatro rutas)', async () => {
    const id = '00000000-0000-0000-0000-000000000000';
    expect((await request(app).get(`${API}/finance`)).status).toBe(401);
    expect((await request(app).post(`${API}/finance`).send({})).status).toBe(401);
    for (const token of [(await loginManicurist()).token, (await registerClient('c@test.com')).token]) {
      expect((await request(app).get(`${API}/finance`).set(bearer(token))).status).toBe(403);
      expect((await request(app).post(`${API}/finance`).set(bearer(token)).send({})).status).toBe(403);
      expect((await request(app).patch(`${API}/finance/${id}`).set(bearer(token)).send({ amount: 1 })).status).toBe(403);
      expect((await request(app).delete(`${API}/finance/${id}`).set(bearer(token))).status).toBe(403);
    }
    expect((await summary('')).status).toBe(200);
  });

  it('crear, editar y borrar (lógico) una clienta sin cita y un egreso', async () => {
    const svc = await db().catalogService.findFirstOrThrow({ where: { deletedAt: null } });
    const walk = await create({ kind: 'WALK_IN', amount: 18.5, date: '2027-01-10', clientName: '  Lucía ', serviceId: svc.id, note: 'Llegó sin cita' });
    expect(walk.status).toBe(201);
    expect(walk.body.data).toMatchObject({
      kind: 'WALK_IN', category: null, amount: 18.5, date: '2027-01-10',
      clientName: 'Lucía', serviceId: svc.id, serviceName: svc.name, note: 'Llegó sin cita',
    });

    const exp = await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 12, date: '2027-01-11', category: 'PURCHASE', note: 'Esmaltes' });
    expect(exp.status).toBe(201);
    expect(exp.body.data).toMatchObject({ kind: 'EXPENSE', category: 'PURCHASE', amount: 12, clientName: null, serviceId: null });

    // Editar: lo que no viene no cambia; null borra
    const ed1 = await request(app).patch(`${API}/finance/${walk.body.data.id}`).set(auth()).send({ amount: 20, note: null });
    expect(ed1.status).toBe(200);
    expect(ed1.body.data).toMatchObject({ amount: 20, note: null, clientName: 'Lucía', serviceName: svc.name });
    const ed2 = await request(app).patch(`${API}/finance/${exp.body.data.id}`).set(auth()).send({ category: 'INVESTMENT', date: '2027-01-12' });
    expect(ed2.body.data).toMatchObject({ category: 'INVESTMENT', date: '2027-01-12', amount: 12 });

    // Borrar: lógico (la fila queda con deleted_at) y luego 404
    const del = await request(app).delete(`${API}/finance/${exp.body.data.id}`).set(auth());
    expect(del.status).toBe(200);
    const row = await db().financeEntry.findUniqueOrThrow({ where: { id: exp.body.data.id } });
    expect(row.deletedAt).not.toBeNull();
    expect((await request(app).delete(`${API}/finance/${exp.body.data.id}`).set(auth())).status).toBe(404);
    expect((await request(app).patch(`${API}/finance/${exp.body.data.id}`).set(auth()).send({ amount: 1 })).status).toBe(404);

    const s = (await summary('?from=2027-01-01&to=2027-01-31')).body.data;
    expect(s.expenses).toEqual({ total: 0, count: 0, byCategory: { PURCHASE: 0, INVESTMENT: 0, FIXED: 0, OTHER: 0 } });
    expect(s.income.walkIns).toEqual({ total: 20, count: 1 });
  });

  it('una clienta sin cita NO crea una cita ni ocupa turno', async () => {
    const before = await db().appointment.count();
    await create({ kind: 'WALK_IN', amount: 15, date: '2027-01-10' });
    expect(await db().appointment.count()).toBe(before);
  });

  it('validaciones → 422', async () => {
    const svcId = (await db().catalogService.findFirstOrThrow({ where: { deletedAt: null } })).id;
    const bad: object[] = [
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 0, date: '2027-01-10', category: 'OTHER' }, // monto 0
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: -5, date: '2027-01-10', category: 'OTHER' }, // negativo
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 1.234, date: '2027-01-10', category: 'OTHER' }, // 3 decimales
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: '10', date: '2027-01-10', category: 'OTHER' }, // texto
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '2027-01-10', category: 'COMIDA' }, // categoría inválida
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '2027-01-10' }, // egreso sin categoría
      { kind: 'WALK_IN', amount: 10, date: '2027-01-10', category: 'OTHER' }, // sin cita con categoría
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '2027-02-30', category: 'OTHER' }, // fecha inexistente
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '10/01/2027', category: 'OTHER' }, // formato
      { kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, category: 'OTHER' }, // sin fecha
      { kind: 'INCOME', amount: 10, date: '2027-01-10' }, // tipo inválido
      { kind: 'WALK_IN', amount: 10, date: '2027-01-10', serviceId: 'no-uuid' }, // servicio no UUID
      { kind: 'WALK_IN', amount: 10, date: '2027-01-10', note: 'x'.repeat(301) }, // nota larga
      { kind: 'WALK_IN', amount: 10, date: '2027-01-10', extra: true }, // .strict()
      { kind: 'WALK_IN', amount: 10, date: '2027-01-10', serviceId: '00000000-0000-0000-0000-000000000000' }, // servicio inexistente
    ];
    for (const body of bad) {
      const r = await create(body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await db().financeEntry.count()).toBe(0);

    const walk = (await create({ kind: 'WALK_IN', amount: 10, date: '2027-01-10', serviceId: svcId })).body.data;
    const exp = (await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '2027-01-10', category: 'FIXED' })).body.data;
    const patch = (id: string, body: object) => request(app).patch(`${API}/finance/${id}`).set(auth()).send(body);
    expect((await patch(walk.id, { category: 'OTHER' })).status).toBe(422); // sin cita no lleva categoría
    expect((await patch(exp.id, { clientName: 'Ana' })).status).toBe(422); // egreso no lleva clienta
    expect((await patch(exp.id, {})).status).toBe(422); // nada que cambiar
    expect((await patch(exp.id, { kind: 'WALK_IN' })).status).toBe(422); // kind no se cambia
    expect((await patch(exp.id, { amount: 0 })).status).toBe(422);
  });

  it('la BD también protege las reglas (CHECK), aunque se salte la API', async () => {
    const base = { amount: 10, entryDate: new Date('2027-01-10T00:00:00Z') };
    const bad = [
      { ...base, kind: 'INCOME' },
      { ...base, kind: 'EXPENSE' }, // egreso sin categoría
      { ...base, kind: 'EXPENSE', category: 'COMIDA' },
      { ...base, kind: 'WALK_IN', category: 'OTHER' },
      { ...base, kind: 'WALK_IN', amount: 0 },
      { ...base, kind: 'WALK_IN', note: 'x'.repeat(301) },
    ];
    for (const data of bad) {
      await expect(db().financeEntry.create({ data }), JSON.stringify(data)).rejects.toThrow();
    }
    expect(await db().financeEntry.count()).toBe(0);
  });

  it('ids raros o inexistentes → 404 (nunca 500)', async () => {
    for (const id of ['abc', '123', '00000000-0000-0000-0000-000000000000']) {
      expect((await request(app).patch(`${API}/finance/${id}`).set(auth()).send({ amount: 1 })).status, id).toBe(404);
      expect((await request(app).delete(`${API}/finance/${id}`).set(auth())).status, id).toBe(404);
    }
  });

  it('resumen: ingresos = atendidas + sin cita; egresos por categoría; balance; anticipos; canceladas no suman', async () => {
    // Enero 2027 (hora del estudio, UTC-5)
    await seedAppt('2027-01-05T15:00:00Z', 'COMPLETED', 25, 5, 'Ana'); // ingreso
    await seedAppt('2027-01-06T15:00:00Z', 'CONFIRMED', 30, 5); // anticipo, no ingreso
    await seedAppt('2027-01-07T15:00:00Z', 'CONFIRMED', 30, 7.5); // anticipo
    await seedAppt('2027-01-08T15:00:00Z', 'CANCELLED', 99, 5); // nada
    await seedAppt('2027-01-09T15:00:00Z', 'EXPIRED', 99, 5); // nada
    await seedAppt('2027-01-10T15:00:00Z', 'PENDING_PAYMENT', 99, 5); // nada
    await seedAppt('2027-02-02T15:00:00Z', 'COMPLETED', 99, 5); // otro mes
    await create({ kind: 'WALK_IN', amount: 15, date: '2027-01-12', clientName: 'Rosa' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 10, date: '2027-01-03', category: 'PURCHASE' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 40, date: '2027-01-15', category: 'FIXED' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 2, date: '2027-01-31', category: 'PURCHASE' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 500, date: '2027-02-01', category: 'INVESTMENT' }); // otro mes

    const res = await summary('?from=2027-01-01&to=2027-01-31');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d).toMatchObject({ from: '2027-01-01', to: '2027-01-31', timezone: 'America/Guayaquil', currency: 'USD' });
    expect(d.income).toEqual({ total: 40, appointments: { total: 25, count: 1 }, walkIns: { total: 15, count: 1 } });
    expect(d.expenses).toEqual({ total: 52, count: 3, byCategory: { PURCHASE: 12, INVESTMENT: 0, FIXED: 40, OTHER: 0 } });
    expect(d.balance).toBe(-12);
    expect(d.pendingDeposits).toEqual({ total: 12.5, count: 2 });
    expect(d.incomeItems.map((i: { source: string; date: string; clientName: string; amount: number }) => [i.source, i.date, i.clientName, i.amount])).toEqual([
      ['APPOINTMENT', '2027-01-05', 'Ana', 25],
      ['WALK_IN', '2027-01-12', 'Rosa', 15],
    ]);
    expect(d.incomeItems[1].entry).toMatchObject({ kind: 'WALK_IN', clientName: 'Rosa' });
    expect(d.expenseItems.map((e: { date: string }) => e.date)).toEqual(['2027-01-03', '2027-01-15', '2027-01-31']);
  });

  it('balance con decimales exactos (0.10 + 0.20 − 0.30 = 0)', async () => {
    await seedAppt('2027-03-01T15:00:00Z', 'COMPLETED', 0.1);
    await create({ kind: 'WALK_IN', amount: 0.2, date: '2027-03-02' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 0.3, date: '2027-03-03', category: 'OTHER' });
    await create({ kind: 'EXPENSE', itemName: 'Esmalte', amount: 0.01, date: '2027-03-03', category: 'OTHER' });
    const d = (await summary('?from=2027-03-01&to=2027-03-31')).body.data;
    expect(d.income.total).toBe(0.3);
    expect(d.expenses.total).toBe(0.31);
    expect(d.balance).toBe(-0.01);
  });

  it('zona horaria: una cita de las 19:00 del 31 de enero (00:00 UTC del 1 de febrero) cuenta en enero', async () => {
    await seedAppt('2027-02-01T00:00:00Z', 'COMPLETED', 10);
    await seedAppt('2027-02-01T00:30:00Z', 'CONFIRMED', 30, 5); // 19:30 del 31: anticipo de enero
    const jan = (await summary('?from=2027-01-01&to=2027-01-31')).body.data;
    const feb = (await summary('?from=2027-02-01&to=2027-02-28')).body.data;
    expect(jan.income.appointments).toEqual({ total: 10, count: 1 });
    expect(jan.incomeItems[0].date).toBe('2027-01-31');
    expect(jan.pendingDeposits).toEqual({ total: 5, count: 1 });
    expect(feb.income.appointments).toEqual({ total: 0, count: 0 });
    expect(feb.pendingDeposits).toEqual({ total: 0, count: 0 });
  });

  it('fechas del resumen inválidas → 422; sin parámetros = mes en curso', async () => {
    for (const q of ['?from=2027-01-31&to=2027-01-01', '?from=2027-01-01', '?from=2027-02-30&to=2027-03-01', '?from=2025-01-01&to=2027-01-01']) {
      const r = await summary(q);
      expect(r.status, q).toBe(422);
    }
    const d = (await summary('')).body.data;
    expect(d.from.slice(8)).toBe('01');
    expect(d.income.total).toBe(0);
  });

  describe('egresos: qué se compró, cantidad y dónde', () => {
    it('se guardan, se editan y salen en el resumen', async () => {
      const r = await create({
        kind: 'EXPENSE', amount: 24, date: '2027-01-10', category: 'PURCHASE',
        itemName: '  Esmalte semipermanente rosa ', quantity: 3, storeName: 'Distribuidora Belleza',
      });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({ itemName: 'Esmalte semipermanente rosa', quantity: 3, storeName: 'Distribuidora Belleza' });

      // Sin cantidad ni lugar: quedan en null
      const inv = (await create({ kind: 'EXPENSE', amount: 80, date: '2027-01-11', category: 'INVESTMENT', itemName: 'Lámpara UV' })).body.data;
      expect(inv).toMatchObject({ itemName: 'Lámpara UV', quantity: null, storeName: null });

      const ed = await request(app).patch(`${API}/finance/${r.body.data.id}`).set(auth()).send({ itemName: 'Esmalte nude', quantity: null, storeName: '' });
      expect(ed.status).toBe(200);
      expect(ed.body.data).toMatchObject({ itemName: 'Esmalte nude', quantity: null, storeName: null, amount: 24 });

      const items = (await summary('?from=2027-01-01&to=2027-01-31')).body.data.expenseItems;
      expect(items.map((e: { itemName: string }) => e.itemName)).toEqual(['Esmalte nude', 'Lámpara UV']);
    });

    it('egreso nuevo sin "qué compraste", cantidad inválida o datos en una clienta sin cita → 422', async () => {
      const base = { kind: 'EXPENSE', amount: 10, date: '2027-01-10', category: 'OTHER' };
      const bad: object[] = [
        base, // sin itemName
        { ...base, itemName: '   ' },
        { ...base, itemName: 'x'.repeat(121) },
        { ...base, itemName: 'Limas', quantity: 0 },
        { ...base, itemName: 'Limas', quantity: 1.5 },
        { ...base, itemName: 'Limas', quantity: '3' },
        { ...base, itemName: 'Limas', storeName: 'x'.repeat(121) },
        { kind: 'WALK_IN', amount: 10, date: '2027-01-10', itemName: 'Limas' },
        { kind: 'WALK_IN', amount: 10, date: '2027-01-10', quantity: 2 },
        { kind: 'WALK_IN', amount: 10, date: '2027-01-10', storeName: 'Tienda' },
      ];
      for (const body of bad) {
        const res = await create(body);
        expect(res.status, JSON.stringify(body)).toBe(422);
      }
      const walk = (await create({ kind: 'WALK_IN', amount: 10, date: '2027-01-10' })).body.data;
      const exp = (await create({ ...base, itemName: 'Limas' })).body.data;
      const patch = (id: string, body: object) => request(app).patch(`${API}/finance/${id}`).set(auth()).send(body);
      expect((await patch(walk.id, { itemName: 'Limas' })).status).toBe(422);
      expect((await patch(walk.id, { quantity: 2 })).status).toBe(422);
      expect((await patch(exp.id, { itemName: null })).status).toBe(422); // no se puede borrar
      expect((await patch(exp.id, { itemName: '' })).status).toBe(422);
    });

    it('egresos guardados antes (sin itemName) siguen funcionando: se listan, suman y se editan', async () => {
      // Fila "vieja", como las creadas antes de esta migración
      const old = await db().financeEntry.create({
        data: { kind: 'EXPENSE', category: 'FIXED', amount: 50, entryDate: new Date('2027-01-05T00:00:00Z') },
      });
      const d = (await summary('?from=2027-01-01&to=2027-01-31')).body.data;
      expect(d.expenses.total).toBe(50);
      expect(d.expenseItems[0]).toMatchObject({ id: old.id, itemName: null, quantity: null, storeName: null, category: 'FIXED' });
      // Se puede editar sin tocar itemName, y también completarlo
      expect((await request(app).patch(`${API}/finance/${old.id}`).set(auth()).send({ amount: 55 })).status).toBe(200);
      const done = await request(app).patch(`${API}/finance/${old.id}`).set(auth()).send({ itemName: 'Arriendo de diciembre' });
      expect(done.body.data).toMatchObject({ itemName: 'Arriendo de diciembre', amount: 55 });
    });

    it('la BD rechaza datos de egreso en una clienta sin cita y cantidades inválidas (CHECK)', async () => {
      const base = { amount: 10, entryDate: new Date('2027-01-10T00:00:00Z') };
      const bad = [
        { ...base, kind: 'WALK_IN', itemName: 'Limas' },
        { ...base, kind: 'WALK_IN', quantity: 1 },
        { ...base, kind: 'WALK_IN', storeName: 'Tienda' },
        { ...base, kind: 'EXPENSE', category: 'OTHER', quantity: 0 },
        { ...base, kind: 'EXPENSE', category: 'OTHER', itemName: '' },
      ];
      for (const data of bad) {
        await expect(db().financeEntry.create({ data }), JSON.stringify(data)).rejects.toThrow();
      }
    });
  });
});

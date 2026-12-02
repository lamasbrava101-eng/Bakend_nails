/**
 * P6 — GET /reports/cash (solo ADMIN). Decisión d: dos montos separados.
 *  deposits          = Σ deposit_amount de CONFIRMED + COMPLETED (depósito copiado en cada cita)
 *  completedServices = Σ price_total de COMPLETED
 * Rango en días del estudio (America/Guayaquil, UTC-5), por fecha de inicio de la cita.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, API, bearer, loginAdmin, loginManicurist, registerClient, resetData } from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { resolveRange } from '../../src/services/report.service.js';
import { toStudyDate } from '../../src/utils/time.js';

type Status = 'PENDING_PAYMENT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
const db = () => getPrisma();

/** Inserta una cita directa en la BD (los estados y montos son lo que se prueba, no el flujo de reserva). */
async function seedAppt(startIso: string, status: Status, priceTotal: number, depositAmount = 5, deleted = false) {
  const svc = await db().catalogService.findFirstOrThrow({ where: { deletedAt: null } });
  const startAt = new Date(startIso);
  return db().appointment.create({
    data: {
      clientName: 'Reporte', clientPhone: '+593900000000', clientEmail: 'r@test.com',
      serviceId: svc.id, serviceName: svc.name, length: 'M',
      startAt, endAt: new Date(startAt.getTime() + 3 * 3600_000), durationMin: 60,
      priceTotal, depositAmount, status, deletedAt: deleted ? new Date() : null,
    },
  });
}

const cash = async (query: string, token?: string) => {
  const t = token ?? (await loginAdmin()).token;
  return request(app).get(`${API}/reports/cash${query}`).set(bearer(t));
};

describe('P6: GET /reports/cash', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('solo ADMIN: sin sesión 401, manicurista y clienta 403', async () => {
    expect((await request(app).get(`${API}/reports/cash`)).status).toBe(401);
    expect((await cash('', (await loginManicurist()).token)).status).toBe(403);
    expect((await cash('', (await registerClient('c@test.com')).token)).status).toBe(403);
    expect((await cash('')).status).toBe(200);
  });

  it('dos montos separados; excluye pendientes, canceladas, expiradas, borradas y fuera de rango', async () => {
    // Enero 2027, horas del estudio (UTC-5)
    await seedAppt('2027-01-05T13:00:00Z', 'CONFIRMED', 15, 5); // depósito sí, servicio no
    await seedAppt('2027-01-06T13:00:00Z', 'COMPLETED', 20.5, 5); // ambos
    await seedAppt('2027-01-07T13:00:00Z', 'COMPLETED', 30.25, 7); // ambos; depósito distinto (copiado)
    await seedAppt('2027-01-08T13:00:00Z', 'PENDING_PAYMENT', 99, 5); // ninguno
    await seedAppt('2027-01-09T13:00:00Z', 'CANCELLED', 99, 5); // ninguno
    await seedAppt('2027-01-10T13:00:00Z', 'EXPIRED', 99, 5); // ninguno
    await seedAppt('2027-01-11T13:00:00Z', 'COMPLETED', 99, 5, true); // borrada: ninguno
    await seedAppt('2027-02-02T13:00:00Z', 'COMPLETED', 99, 5); // fuera de rango

    const res = await cash('?from=2027-01-01&to=2027-01-31');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      from: '2027-01-01',
      to: '2027-01-31',
      timezone: 'America/Guayaquil',
      currency: 'USD',
      deposits: { total: 17, count: 3 },
      completedServices: { total: 50.75, count: 2 },
      appointments: {
        total: 6,
        byStatus: { PENDING_PAYMENT: 1, CONFIRMED: 1, COMPLETED: 2, CANCELLED: 1, EXPIRED: 1 },
      },
    });
  });

  it('zona horaria: la noche del 31 de enero en Ecuador (ya 1 de febrero en UTC) cuenta en enero', async () => {
    await seedAppt('2027-02-01T00:00:00Z', 'COMPLETED', 10, 5); // 31/01 19:00 en Guayaquil
    await seedAppt('2027-01-01T00:30:00Z', 'COMPLETED', 40, 5); // 31/12/2026 19:30 en Guayaquil
    const jan = (await cash('?from=2027-01-01&to=2027-01-31')).body.data;
    const feb = (await cash('?from=2027-02-01&to=2027-02-28')).body.data;
    const dec = (await cash('?from=2026-12-01&to=2026-12-31')).body.data;
    expect(jan.completedServices).toEqual({ total: 10, count: 1 });
    expect(feb.completedServices).toEqual({ total: 0, count: 0 });
    expect(dec.completedServices).toEqual({ total: 40, count: 1 });
    // Un solo día también funciona (from = to)
    expect((await cash('?from=2027-01-31&to=2027-01-31')).body.data.completedServices.count).toBe(1);
  });

  // Postgres suma cada estado en numeric (exacto); en JS solo se juntan los grupos CONFIRMED + COMPLETED.
  // Por eso el 0.10 y el 0.20 van en grupos distintos: sumados como float darían 0.30000000000000004.
  it('centavos exactos al juntar estados: depósitos 0.10 (COMPLETED) + 0.20 (CONFIRMED) = 0.30', async () => {
    await seedAppt('2027-03-01T13:00:00Z', 'COMPLETED', 0.1, 0.1);
    await seedAppt('2027-03-02T13:00:00Z', 'CONFIRMED', 9, 0.2);
    const d = (await cash('?from=2027-03-01&to=2027-03-31')).body.data;
    expect(d.deposits).toEqual({ total: 0.3, count: 2 });
    expect(d.completedServices).toEqual({ total: 0.1, count: 1 });
  });

  it('cambiar el depósito en la configuración no altera reportes pasados', async () => {
    await seedAppt('2027-01-05T13:00:00Z', 'CONFIRMED', 15, 5);
    const before = (await cash('?from=2027-01-01&to=2027-01-31')).body.data.deposits;
    const admin = await loginAdmin();
    await request(app).put(`${API}/studio-config`).set(bearer(admin.token)).send({ depositAmount: 7 });
    const after = (await cash('?from=2027-01-01&to=2027-01-31', admin.token)).body.data.deposits;
    expect(after).toEqual(before);
    expect(after.total).toBe(5);
  });

  it('sin citas: totales en cero (no null)', async () => {
    const d = (await cash('?from=2030-01-01&to=2030-01-31')).body.data;
    expect(d.deposits).toEqual({ total: 0, count: 0 });
    expect(d.completedServices).toEqual({ total: 0, count: 0 });
    expect(d.appointments.total).toBe(0);
  });

  it('validación de fechas → 422', async () => {
    const admin = await loginAdmin();
    for (const q of [
      '?from=2027-01-31&to=2027-01-01', // from > to
      '?from=2027-01-01', // solo uno
      '?from=01-01-2027&to=2027-01-31', // formato
      '?from=2027-02-30&to=2027-03-01', // fecha inexistente
      '?from=2025-01-01&to=2027-01-01', // más de 366 días
      '?from=2027-01-01&to=2027-01-31&from=2027-02-01', // parámetro repetido
    ]) {
      const r = await cash(q, admin.token);
      expect(r.status, q).toBe(422);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('sin parámetros: mes en curso del estudio, del día 1 a hoy', async () => {
    const d = (await cash('')).body.data;
    const today = toStudyDate(new Date());
    expect(d.to).toBe(today);
    expect(d.from).toBe(`${today.slice(0, 8)}01`);
    // 1 de marzo 02:00 UTC = 28 de febrero 21:00 en Guayaquil → mes de febrero
    expect(resolveRange(undefined, undefined, new Date('2027-03-01T02:00:00Z'))).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
});

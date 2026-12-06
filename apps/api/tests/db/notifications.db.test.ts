/**
 * Fase 4.7: avisos a la clienta cuando su anticipo se aprueba o se rechaza, y Expo push tokens.
 * El push nunca sale a la red: se prueba con un fetch falso (setPushFetch).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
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
  type Session,
} from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { EXPO_PUSH_URL, setPushFetch } from '../../src/notifications/expoPush.js';
import { localTimeToUtc } from '../../src/utils/time.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const db = () => getPrisma();
const TOKEN_ANA = 'ExponentPushToken[ana-telefono-1]';
const TOKEN_EVA = 'ExponentPushToken[eva-telefono-1]';

let ana: Session;
let eva: Session;

/** Cita de la clienta (Pedicure) con comprobante subido, lista para aprobar o rechazar. */
async function bookWithVoucher(owner: Session, hhmm = '09:00', daysAhead = 3): Promise<string> {
  const services = (await request(app).get(`${API}/catalog/services`)).body.data as Array<{ id: string; name: string }>;
  const pedicure = services.find((s) => s.name === 'Pedicure')!.id;
  const res = await request(app)
    .post(`${API}/appointments`)
    .set(bearer(owner.token))
    .send({
      clientName: 'Clienta',
      clientPhone: '0991234567',
      clientEmail: owner.user.email,
      startAt: localTimeToUtc(futureWorkingDate(daysAhead), hhmm).toISOString(),
      items: [{ serviceId: pedicure }],
    });
  expect(res.status).toBe(201);
  const v = await request(app).post(`${API}/appointments/${res.body.data.id}/voucher`).set(bearer(owner.token)).send({ voucherData: FAKE_VOUCHER });
  expect(v.status).toBe(200);
  return res.body.data.id;
}

interface CapturedPush {
  url: string;
  headers: Record<string, string>;
  messages: Array<{ to: string; title: string; body: string; channelId?: string; data?: Record<string, unknown> }>;
}

/** fetch falso de Expo: guarda lo enviado y responde los tickets que se le indiquen. */
function fakeExpo(tickets: (to: string) => object = () => ({ status: 'ok', id: 'ticket-1' })) {
  const calls: CapturedPush[] = [];
  setPushFetch(async (url, init) => {
    const messages = JSON.parse(String(init.body)) as CapturedPush['messages'];
    calls.push({ url, headers: init.headers as Record<string, string>, messages });
    return new Response(JSON.stringify({ data: messages.map((m) => tickets(m.to)) }), { status: 200 });
  });
  return calls;
}

const notices = async (s: Session) => (await request(app).get(`${API}/me/notifications`).set(bearer(s.token))).body.data as Array<{
  id: string;
  appointmentId: string;
  kind: string;
  appointment: { services: string[]; startAt: string; status: string };
}>;

describe('Avisos a la clienta y push (fase 4.7)', () => {
  beforeEach(async () => {
    await resetData();
    ana = await registerClient('ana.avisos@test.com');
    eva = await registerClient('eva.avisos@test.com');
  });

  it('aprobar crea el aviso solo para la dueña; se marca visto al abrir la cita y no se repite', async () => {
    const id = await bookWithVoucher(ana);
    const mani = await loginManicurist();
    expect((await request(app).post(`${API}/appointments/${id}/approve`).set(bearer(mani.token))).status).toBe(200);

    const mine = await notices(ana);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ appointmentId: id, kind: 'CONFIRMED', appointment: { services: ['Pedicure'], status: 'CONFIRMED' } });
    expect(await notices(eva)).toHaveLength(0);
    const row = await db().appointmentNotification.findFirstOrThrow({ where: { appointmentId: id } });
    expect(row.notifiedAt).toBeInstanceOf(Date);
    expect(row.seenAt).toBeNull();

    // Otra clienta no puede marcar el aviso ajeno
    const evaSeen = await request(app).post(`${API}/me/notifications/seen`).set(bearer(eva.token)).send({ appointmentId: id });
    expect(evaSeen.body.data.updated).toBe(0);
    expect(await notices(ana)).toHaveLength(1);

    const seen = await request(app).post(`${API}/me/notifications/seen`).set(bearer(ana.token)).send({ appointmentId: id });
    expect(seen.body.data.updated).toBe(1);
    expect(await notices(ana)).toHaveLength(0);
    expect((await db().appointmentNotification.findFirstOrThrow({ where: { appointmentId: id } })).seenAt).not.toBeNull();
    // Volver a abrirla no cambia nada (no se repite)
    expect((await request(app).post(`${API}/me/notifications/seen`).set(bearer(ana.token)).send({ appointmentId: id })).body.data.updated).toBe(0);
    // id que no es UUID: 0, no 500
    expect((await request(app).post(`${API}/me/notifications/seen`).set(bearer(ana.token)).send({ appointmentId: 'x' })).body.data.updated).toBe(0);
    expect((await request(app).get(`${API}/me/notifications`)).status).toBe(401);
  });

  it('rechazar crea el aviso REJECTED (también desde la ruta de admin)', async () => {
    const id = await bookWithVoucher(ana);
    const admin = await loginAdmin();
    expect((await request(app).post(`${API}/admin/appointments/${id}/reject`).set(bearer(admin.token))).status).toBe(200);
    const mine = await notices(ana);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: 'REJECTED', appointment: { status: 'CANCELLED' } });
  });

  it('push: se envía a los teléfonos activos de la dueña, con el id de la cita; nunca a otra clienta', async () => {
    const calls = fakeExpo();
    expect((await request(app).post(`${API}/me/push-tokens`).set(bearer(ana.token)).send({ token: TOKEN_ANA, platform: 'android' })).status).toBe(201);
    expect((await request(app).post(`${API}/me/push-tokens`).set(bearer(eva.token)).send({ token: TOKEN_EVA, platform: 'ios' })).status).toBe(201);

    const id = await bookWithVoucher(ana);
    const mani = await loginManicurist();
    await request(app).post(`${API}/appointments/${id}/approve`).set(bearer(mani.token));

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(EXPO_PUSH_URL);
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(calls[0].messages).toHaveLength(1);
    const [msg] = calls[0].messages;
    expect(msg.to).toBe(TOKEN_ANA);
    expect(msg.title).toBe('🎉 ¡Tu cita fue confirmada!');
    expect(msg.body).toMatch(/^Pedicure · .+ \d{2}:\d{2}$/);
    expect(msg.channelId).toBe('appointment-updates');
    expect(msg.data).toMatchObject({ appointmentId: id, kind: 'CONFIRMED' });
    expect((await db().appointmentNotification.findFirstOrThrow({ where: { appointmentId: id } })).pushSentAt).not.toBeNull();

    // Rechazo: otro mensaje, sin detalles de la cita
    const id2 = await bookWithVoucher(ana, '14:00', 5);
    await request(app).post(`${API}/appointments/${id2}/reject`).set(bearer(mani.token));
    expect(calls[1].messages[0]).toMatchObject({ to: TOKEN_ANA, title: 'Tu comprobante no fue aprobado', body: 'Revisa tu cita.' });
  });

  it('un error del push nunca rompe la aprobación; DeviceNotRegistered desactiva el token', async () => {
    await request(app).post(`${API}/me/push-tokens`).set(bearer(ana.token)).send({ token: TOKEN_ANA, platform: 'android' });
    const mani = await loginManicurist();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // 1) La red falla
    setPushFetch(async () => {
      throw new Error('getaddrinfo ENOTFOUND exp.host');
    });
    const id1 = await bookWithVoucher(ana);
    const ok1 = await request(app).post(`${API}/appointments/${id1}/approve`).set(bearer(mani.token));
    expect(ok1.status).toBe(200);
    expect(ok1.body.data.status).toBe('CONFIRMED');
    const n1 = await db().appointmentNotification.findFirstOrThrow({ where: { appointmentId: id1 } });
    expect(n1.pushSentAt).toBeNull(); // el aviso en la app queda igual
    // El log no lleva el token ni datos de la clienta
    expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN_ANA);
    expect(JSON.stringify(errors.mock.calls)).not.toContain('ana.avisos');

    // 2) Expo responde 500
    setPushFetch(async () => new Response('Internal error', { status: 500 }));
    const id2 = await bookWithVoucher(ana, '14:00', 5);
    expect((await request(app).post(`${API}/appointments/${id2}/approve`).set(bearer(mani.token))).status).toBe(200);

    // 3) El teléfono ya no está registrado → token desactivado
    fakeExpo(() => ({ status: 'error', message: '"ExponentPushToken[...]" is not a registered push notification recipient', details: { error: 'DeviceNotRegistered' } }));
    const id3 = await bookWithVoucher(ana, '09:00', 7);
    expect((await request(app).post(`${API}/appointments/${id3}/approve`).set(bearer(mani.token))).status).toBe(200);
    const token = await db().pushToken.findUniqueOrThrow({ where: { token: TOKEN_ANA } });
    expect(token.active).toBe(false);
    expect(token.disabledAt).not.toBeNull();
    errors.mockRestore();
  });

  it('push tokens: solo la propia usuaria registra y borra los suyos', async () => {
    const reg = () => request(app).post(`${API}/me/push-tokens`).set(bearer(ana.token));
    // Validación
    for (const body of [{ token: 'abc', platform: 'android' }, { token: TOKEN_ANA, platform: 'web' }, { token: TOKEN_ANA }, { token: TOKEN_ANA, platform: 'ios', extra: 1 }]) {
      expect((await reg().send(body)).status).toBe(422);
    }
    expect((await request(app).post(`${API}/me/push-tokens`).send({ token: TOKEN_ANA, platform: 'ios' })).status).toBe(401);
    const mani = await loginManicurist();
    expect((await request(app).post(`${API}/me/push-tokens`).set(bearer(mani.token)).send({ token: TOKEN_ANA, platform: 'ios' })).status).toBe(403);

    // Registrar dos veces: una sola fila
    expect((await reg().send({ token: TOKEN_ANA, platform: 'android' })).status).toBe(201);
    expect((await reg().send({ token: TOKEN_ANA, platform: 'android' })).status).toBe(201);
    expect(await db().pushToken.count({ where: { token: TOKEN_ANA } })).toBe(1);

    // Otra clienta no puede borrar el token de Ana
    const evaDel = await request(app).delete(`${API}/me/push-tokens`).set(bearer(eva.token)).send({ token: TOKEN_ANA });
    expect(evaDel.status).toBe(404);
    expect((await db().pushToken.findUniqueOrThrow({ where: { token: TOKEN_ANA } })).active).toBe(true);

    // Ana cierra sesión: se desactiva (y repetirlo no falla)
    expect((await request(app).delete(`${API}/me/push-tokens`).set(bearer(ana.token)).send({ token: TOKEN_ANA })).status).toBe(200);
    expect((await db().pushToken.findUniqueOrThrow({ where: { token: TOKEN_ANA } })).active).toBe(false);
    expect((await request(app).delete(`${API}/me/push-tokens`).set(bearer(ana.token)).send({ token: TOKEN_ANA })).status).toBe(200);

    // Mismo teléfono, otra cuenta: el token pasa a Eva (Ana ya no recibe avisos en ese teléfono)
    expect((await request(app).post(`${API}/me/push-tokens`).set(bearer(eva.token)).send({ token: TOKEN_ANA, platform: 'android' })).status).toBe(201);
    const row = await db().pushToken.findUniqueOrThrow({ where: { token: TOKEN_ANA } });
    expect(row.userId).toBe(eva.user.id);
    expect(row.active).toBe(true);
  });
});

/**
 * P5 — Comprobantes en Storage y privacidad de cada cita (RN-01).
 *  - Acceso: staff, dueña con sesión o token de reserva. Cualquier otra persona → 404.
 *  - Comprobante: tipo por firma de bytes, tamaño, sin enlaces; la BD guarda solo la ruta;
 *    las respuestas llevan una URL firmada de corta duración.
 *  - Compensación: si la BD no guarda la referencia, el archivo subido se borra.
 *  - Driver de Supabase verificado con un fetch falso (nunca contra un proyecto real).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  availability,
  bearer,
  book,
  bookingBody,
  catalogFixture,
  FAKE_VOUCHER,
  futureWorkingDate,
  loginAdmin,
  loginManicurist,
  registerClient,
  resetData,
  withToken,
} from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import {
  createVoucherStorageFromEnv,
  getVoucherStorage,
  LocalVoucherStorage,
  setVoucherStorage,
  SupabaseVoucherStorage,
  type VoucherStorage,
} from '../../src/storage/voucherStorage.js';
import { parseVoucherImage } from '../../src/utils/voucherImage.js';
import { hashAppointmentToken } from '../../src/utils/appointmentToken.js';
import { env, voucherEnv } from '../../src/config/env.js';
import * as ocr from '../../src/utils/voucherOcr.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const db = () => getPrisma();
const storage = () => getVoucherStorage() as LocalVoucherStorage;
const PNG_BYTES = Buffer.from(FAKE_VOUCHER.split(',')[1], 'base64');

afterEach(() => {
  vi.mocked(ocr.validateVoucherImage).mockReset();
  vi.mocked(ocr.validateVoucherImage).mockImplementation(async () => ({ ok: true, text: '' }));
});

describe('P5: acceso a una cita (RN-01)', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('GET /appointments/:id: solo staff, dueña o token de reserva; el resto recibe 404', async () => {
    const ana = await registerClient('ana@test.com');
    const otra = await registerClient('otra@test.com');
    const admin = await loginAdmin();
    const mani = await loginManicurist();
    const created = (await book(futureWorkingDate(), { clientId: ana.user.id }, ana)).res;
    const other = (await book(futureWorkingDate(5))).res;
    const id = created.body.data.id;
    const get = (h: Record<string, string> = {}) => request(app).get(`${API}/appointments/${id}`).set(h);

    expect((await get()).status).toBe(404); // sin sesión ni token (antes: 200 con nombre, teléfono y correo)
    expect((await get({ 'X-Appointment-Token': 'inventado' })).status).toBe(404);
    expect((await get(withToken(other))).status).toBe(404); // token de OTRA cita
    expect((await get(bearer(otra.token))).status).toBe(404); // otra clienta con sesión
    expect((await get(withToken(created))).status).toBe(200);
    expect((await get(bearer(ana.token))).status).toBe(200);
    expect((await get(bearer(admin.token))).status).toBe(200);
    expect((await get(bearer(mani.token))).status).toBe(200);
    // Mismo 404 para una cita que no existe: no se puede saber si un UUID es válido
    const missing = await request(app).get(`${API}/appointments/00000000-0000-4000-8000-000000000000`).set(withToken(created));
    expect(missing.status).toBe(404);
  });

  it('Bearer vencido o inválido sin token → 401 (la app renueva la sesión y reintenta)', async () => {
    const { res } = await book(futureWorkingDate());
    const r = await request(app).get(`${API}/appointments/${res.body.data.id}`).set({ Authorization: 'Bearer vencido' });
    expect(r.status).toBe(401);
    // Con token de reserva válido, el Bearer roto no estorba
    const ok = await request(app).get(`${API}/appointments/${res.body.data.id}`).set({ Authorization: 'Bearer vencido', ...withToken(res) });
    expect(ok.status).toBe(200);
  });

  it('cita antigua sin clientId: su dueña (mismo correo) la ve con sesión, como en "Mis citas"', async () => {
    const { res } = await book(futureWorkingDate(), { clientEmail: 'legado@test.com' });
    const owner = await registerClient('legado@test.com');
    expect((await request(app).get(`${API}/appointments/${res.body.data.id}`).set(bearer(owner.token))).status).toBe(200);
  });

  it('POST voucher de un extraño → 404 sin correr OCR ni subir nada', async () => {
    const created = await request(app).post(`${API}/appointments`)
      .send(bookingBody((await availability(futureWorkingDate())).blocks[0].startAt, await catalogFixture()));
    vi.mocked(ocr.validateVoucherImage).mockClear();
    const r = await request(app).post(`${API}/appointments/${created.body.data.id}/voucher`).send({ voucherData: FAKE_VOUCHER });
    expect(r.status).toBe(404);
    expect(ocr.validateVoucherImage).not.toHaveBeenCalled();
    expect(storage().paths()).toHaveLength(0);
  });

  it('flujo de la app móvil: sesión + clientId; comprobante en un segundo paso solo con el Bearer', async () => {
    const ana = await registerClient('movil@test.com');
    const slot = (await availability(futureWorkingDate())).blocks[0].startAt;
    const created = await request(app)
      .post(`${API}/appointments`)
      .set(bearer(ana.token))
      .send(bookingBody(slot, await catalogFixture(), { clientId: ana.user.id }));
    expect(created.status).toBe(201);
    const up = await request(app)
      .post(`${API}/appointments/${created.body.data.id}/voucher`)
      .set(bearer(ana.token))
      .send({ voucherData: FAKE_VOUCHER });
    expect(up.status).toBe(200);
    expect(up.body.data.voucherUrl).toBe(FAKE_VOUCHER);
  });

  it('token de reserva: se entrega solo al crear; la BD guarda únicamente su SHA-256', async () => {
    const { res } = await book(futureWorkingDate());
    const token = res.body.data.accessToken as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes en base64url
    const row = await db().appointment.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(row.accessTokenHash).toBe(hashAppointmentToken(token));
    expect(row.accessTokenHash).not.toContain(token);
    const get = await request(app).get(`${API}/appointments/${res.body.data.id}`).set(withToken(res));
    expect(get.body.data).not.toHaveProperty('accessToken');
    const admin = await loginAdmin();
    const list = await request(app).get(`${API}/admin/appointments`).set(bearer(admin.token));
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(JSON.stringify(list.body)).not.toContain('accessTokenHash');
  });

  it('clientId: sin sesión → 401; clienta a nombre de otra → 403; staff con clienta inexistente → 422', async () => {
    const ana = await registerClient('ana@test.com');
    const bea = await registerClient('bea@test.com');
    const admin = await loginAdmin();
    const date = futureWorkingDate();
    expect((await book(date, { clientId: ana.user.id })).res.status).toBe(401);
    expect((await book(date, { clientId: bea.user.id }, ana)).res.status).toBe(403);
    expect((await book(date, { clientId: '00000000-0000-4000-8000-000000000000' }, admin)).res.status).toBe(422);
    expect((await book(date, { clientId: 'no-es-uuid' }, admin)).res.status).toBe(422);
    expect(await db().appointment.count()).toBe(0);
    // Clienta con sesión SIN clientId (como la web): la cita queda a su nombre
    const ok = await book(date, {}, bea);
    expect(ok.res.status).toBe(201);
    expect(ok.res.body.data.clientId).toBe(bea.user.id);
  });
});

describe('P5: comprobantes en Storage', () => {
  beforeEach(async () => {
    await resetData();
  });

  it('la BD guarda solo la ruta; la respuesta trae una URL firmada (TTL configurado) y nunca la ruta', async () => {
    const signSpy = vi.spyOn(storage(), 'signedUrls');
    const { res } = await book(futureWorkingDate());
    const row = await db().appointment.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(row.voucherPath).toMatch(new RegExp(`^${row.id}/[0-9a-f-]{36}\\.png$`));
    expect(storage().paths()).toEqual([row.voucherPath]);
    expect((await storage().read(row.voucherPath!))!.bytes.equals(PNG_BYTES)).toBe(true);
    expect(res.body.data).not.toHaveProperty('voucherPath');
    expect(res.body.data.voucherUrl).toBe(FAKE_VOUCHER); // driver local: "URL firmada" = data URI
    expect(signSpy).toHaveBeenCalledWith([row.voucherPath], voucherEnv.signedUrlTtlSec);
    expect(voucherEnv.signedUrlTtlSec).toBeGreaterThanOrEqual(600);
    expect(voucherEnv.signedUrlTtlSec).toBeLessThanOrEqual(900);
  });

  it('listas del staff: todas las URL se firman en un solo pedido', async () => {
    await book(futureWorkingDate(3));
    await book(futureWorkingDate(4));
    const admin = await loginAdmin();
    const signSpy = vi.spyOn(storage(), 'signedUrls');
    const list = await request(app).get(`${API}/admin/appointments`).set(bearer(admin.token));
    expect(list.body.data).toHaveLength(2);
    expect(list.body.data.every((a: { voucherUrl: string }) => a.voucherUrl === FAKE_VOUCHER)).toBe(true);
    expect(signSpy).toHaveBeenCalledTimes(1);
  });

  it('validación: enlaces, no-imágenes y tipos falsos → 422 sin OCR ni subida', async () => {
    const pdfAsPng = `data:image/png;base64,${Buffer.from('%PDF-1.7 fake').toString('base64')}`;
    const cases = ['https://evil.example/x.png', 'http://169.254.169.254/latest', 'no es base64 !!', pdfAsPng, 'data:image/png,texto-plano'];
    vi.mocked(ocr.validateVoucherImage).mockClear();
    for (const voucherData of cases) {
      const { res } = await book(futureWorkingDate(), { voucherData });
      expect(res.status, voucherData).toBe(422);
    }
    expect(ocr.validateVoucherImage).not.toHaveBeenCalled();
    expect(storage().paths()).toHaveLength(0);
    expect(await db().appointment.count()).toBe(0);
  });

  it('parseVoucherImage: detecta JPG/PNG/WebP por sus bytes y respeta el tamaño máximo', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
    expect(parseVoucherImage(`data:image/png;base64,${jpg.toString('base64')}`).contentType).toBe('image/jpeg');
    expect(parseVoucherImage(webp.toString('base64')).ext).toBe('webp');
    expect(parseVoucherImage(FAKE_VOUCHER).contentType).toBe('image/png');
    const big = Buffer.concat([PNG_BYTES, Buffer.alloc(2048)]);
    expect(() => parseVoucherImage(big.toString('base64'), 1024)).toThrow(/tamaño máximo/);
  });

  it('compensación: si el INSERT falla (otra reserva ganó el turno durante el OCR), el archivo se borra', async () => {
    const date = futureWorkingDate();
    const fixture = await catalogFixture();
    const slot = (await availability(date)).blocks[0].startAt;
    // Mientras "corre" el OCR de la primera, otra clienta reserva el mismo turno sin comprobante
    vi.mocked(ocr.validateVoucherImage).mockImplementationOnce(async () => {
      const rival = await request(app).post(`${API}/appointments`).send(bookingBody(slot, fixture, { clientEmail: 'rival@test.com' }));
      expect(rival.status).toBe(201);
      return { ok: true as const, text: '' };
    });
    const res = await request(app).post(`${API}/appointments`).send(bookingBody(slot, fixture, { voucherData: FAKE_VOUCHER }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPOINTMENT_OVERLAP');
    expect(storage().paths()).toHaveLength(0); // sin archivos huérfanos
  });

  it('Storage caído → 503 STORAGE_UNAVAILABLE y no se crea la cita', async () => {
    const failing: VoucherStorage = {
      driver: 'local',
      upload: async () => { throw new (await import('../../src/utils/errors.js')).AppError('STORAGE_UNAVAILABLE', 503, 'x'); },
      signedUrls: async (p) => new Map(p.map((x) => [x, null])),
      remove: async () => undefined,
    };
    setVoucherStorage(failing);
    const { res } = await book(futureWorkingDate());
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('STORAGE_UNAVAILABLE');
    expect(await db().appointment.count()).toBe(0);
  });

  it('firma fallida: la cita se responde igual, con voucherUrl null (no rompe la agenda)', async () => {
    const { res } = await book(futureWorkingDate());
    vi.spyOn(storage(), 'signedUrls').mockResolvedValue(new Map());
    const get = await request(app).get(`${API}/appointments/${res.body.data.id}`).set(withToken(res));
    expect(get.status).toBe(200);
    expect(get.body.data.voucherUrl).toBeNull();
    expect(get.body.data.voucherUploadedAt).toEqual(expect.any(String));
  });

  it('reemplazar el comprobante borra el anterior; si la cita expira durante el OCR, se borra el nuevo', async () => {
    const { res } = await book(futureWorkingDate());
    const id = res.body.data.id;
    const first = (await db().appointment.findUniqueOrThrow({ where: { id } })).voucherPath!;
    const jpg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xdb, 9, 9]).toString('base64')}`;
    const up = await request(app).post(`${API}/appointments/${id}/voucher`).set(withToken(res)).send({ voucherData: jpg });
    expect(up.status).toBe(200);
    const second = (await db().appointment.findUniqueOrThrow({ where: { id } })).voucherPath!;
    expect(second).not.toBe(first);
    expect(second.endsWith('.jpg')).toBe(true);
    expect(storage().paths()).toEqual([second]);

    vi.mocked(ocr.validateVoucherImage).mockImplementationOnce(async () => {
      await db().appointment.update({ where: { id }, data: { status: 'EXPIRED' } });
      return { ok: true as const, text: '' };
    });
    const late = await request(app).post(`${API}/appointments/${id}/voucher`).set(withToken(res)).send({ voucherData: FAKE_VOUCHER });
    expect(late.status).toBe(409);
    expect(storage().paths()).toEqual([second]); // el recién subido se borró; el vigente sigue
  });
});

describe('P5: driver de Supabase Storage (fetch falso, sin red)', () => {
  type Call = { method: string; url: string; body: unknown; headers: Record<string, string> };

  function fakeFetch(calls: Call[], fail = false): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      let body: unknown = init?.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* binario */ } }
      calls.push({ method, url, body, headers });
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
      if (fail) return json({ statusCode: '500', error: 'boom', message: 'boom' }, 500);
      if (url.includes('/object/sign/')) {
        const paths = (body as { paths: string[] }).paths;
        return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/vouchers/${p}?token=t`, error: null })));
      }
      if (method === 'DELETE') return json([]);
      return json({ Key: 'vouchers/x', Id: 'id-1' });
    }) as typeof fetch;
  }

  it('sube al bucket privado con la clave de servicio, firma por lote con el TTL y borra', async () => {
    const calls: Call[] = [];
    const s = new SupabaseVoucherStorage('https://proyecto.supabase.co', 'service-role-falsa', 'vouchers', fakeFetch(calls));
    await s.upload('cita-1/a.png', PNG_BYTES, 'image/png');
    const urls = await s.signedUrls(['cita-1/a.png', 'cita-2/b.jpg'], 900);
    await s.remove(['cita-1/a.png']);

    const [up, sign, del] = calls;
    expect(up.method).toBe('POST');
    expect(up.url).toBe('https://proyecto.supabase.co/storage/v1/object/vouchers/cita-1/a.png');
    expect(up.headers.authorization).toBe('Bearer service-role-falsa');
    expect(up.headers['x-upsert']).toBe('false');
    expect(sign.url).toBe('https://proyecto.supabase.co/storage/v1/object/sign/vouchers');
    expect(sign.body).toEqual({ expiresIn: 900, paths: ['cita-1/a.png', 'cita-2/b.jpg'] });
    expect(urls.get('cita-2/b.jpg')).toMatch(/^https:\/\/proyecto\.supabase\.co\/storage\/v1\/object\/sign\/vouchers\/cita-2\/b\.jpg\?token=t/);
    expect(del.method).toBe('DELETE');
    expect(del.body).toEqual({ prefixes: ['cita-1/a.png'] });
  });

  it('error del proveedor al subir → 503 sin filtrar detalles; al firmar → URL null', async () => {
    const s = new SupabaseVoucherStorage('https://proyecto.supabase.co', 'k', 'vouchers', fakeFetch([], true));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(s.upload('c/a.png', PNG_BYTES, 'image/png')).rejects.toMatchObject({ status: 503, code: 'STORAGE_UNAVAILABLE' });
    expect((await s.signedUrls(['c/a.png'], 900)).get('c/a.png')).toBeNull();
    err.mockRestore();
  });

  it('producción sin Supabase configurado: la API no arranca con almacenamiento local', () => {
    const original = { nodeEnv: env.nodeEnv, driver: voucherEnv.driver };
    (env as { nodeEnv: string }).nodeEnv = 'production';
    (voucherEnv as { driver: string }).driver = 'local';
    try {
      expect(() => createVoucherStorageFromEnv()).toThrow(/Supabase/);
      (voucherEnv as { driver: string }).driver = 'supabase';
      expect(() => createVoucherStorageFromEnv()).toThrow(/SUPABASE_URL/);
    } finally {
      (env as { nodeEnv: string }).nodeEnv = original.nodeEnv;
      (voucherEnv as { driver: string }).driver = original.driver;
      setVoucherStorage(new LocalVoucherStorage());
    }
  });
});

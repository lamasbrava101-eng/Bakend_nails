/**
 * Fase 4.5: fotos del diseño y nota por servicio de la cita.
 * Reglas: solo la dueña con sesión sube, borra o edita la nota (otra persona → 404, staff → 403); máximo 3 fotos
 * por servicio; JPG/PNG/WebP por firma de bytes; máximo 5 MB; solo con la cita activa y antes de su inicio (409).
 * El staff ve las fotos (URL firmada) en la agenda; borrar una foto borra el archivo del Storage.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  bearer,
  FAKE_VOUCHER,
  futureWorkingDate,
  login,
  loginAdmin,
  loginManicurist,
  registerClient,
  resetData,
  type Session,
} from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { getDesignStorage, type LocalVoucherStorage } from '../../src/storage/voucherStorage.js';
import { localTimeToUtc } from '../../src/utils/time.js';

vi.mock('../../src/utils/voucherOcr.js', () => ({
  validateVoucherImage: vi.fn(async () => ({ ok: true, text: '' })),
}));

const db = () => getPrisma();
const designs = () => getDesignStorage() as LocalVoucherStorage;
const at = (date: string, hhmm: string) => localTimeToUtc(date, hhmm).toISOString();
const PNG = Buffer.from(FAKE_VOUCHER.split(',')[1], 'base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

interface Booked {
  id: string;
  hands: string; // itemId del Soft Gel
  feet: string; // itemId del Pedicure
}

let ana: Session;

async function book(owner: Session, date = futureWorkingDate(), hhmm = '09:00'): Promise<Booked> {
  const admin = await loginAdmin();
  const created = await request(app)
    .post(`${API}/catalog/services`)
    .set(bearer(admin.token))
    .send({ name: `Soft Gel ${hhmm}`, category: 'SOFT_GEL', basePrice: 25, durationMinMin: 150, durationMaxMin: 180 });
  const services = (await request(app).get(`${API}/catalog/services`)).body.data as Array<{ id: string; name: string }>;
  const pedicure = services.find((s) => s.name === 'Pedicure')!.id;
  const res = await request(app)
    .post(`${API}/appointments`)
    .set(bearer(owner.token))
    .send({
      clientName: 'Ana',
      clientPhone: '0991234567',
      clientEmail: owner.user.email,
      startAt: at(date, hhmm),
      items: [{ serviceId: created.body.data.id, length: 'M' }, { serviceId: pedicure }],
    });
  expect(res.status).toBe(201);
  const items = res.body.data.items as Array<{ id: string; area: string; designPhotos: unknown[]; designNote: unknown }>;
  expect(items.every((i) => typeof i.id === 'string' && Array.isArray(i.designPhotos) && i.designNote === null)).toBe(true);
  return { id: res.body.data.id, hands: items.find((i) => i.area === 'HANDS')!.id, feet: items.find((i) => i.area === 'FEET')!.id };
}

const photosUrl = (b: Booked, item: string) => `${API}/appointments/${b.id}/items/${item}/design-photos`;

function upload(session: Session, url: string, bytes = PNG, filename = 'diseno.png') {
  return request(app).post(url).set(bearer(session.token)).attach('photo', bytes, { filename, contentType: 'image/png' });
}

type PresentedItem = { id: string; designNote: string | null; designPreference?: string | null; designPhotos: Array<{ id: string; url: string | null }> };
const itemOf = (appt: { items: PresentedItem[] }, id: string) => appt.items.find((i) => i.id === id)!;

describe('Fotos del diseño por servicio (fase 4.5)', () => {
  beforeEach(async () => {
    await resetData();
    ana = await registerClient('ana.diseno@test.com');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('la dueña sube fotos a cada servicio por separado; staff y "Mis citas" las ven con URL firmada', async () => {
    const b = await book(ana);
    const up = await upload(ana, photosUrl(b, b.hands));
    expect(up.status).toBe(201);
    expect(itemOf(up.body.data, b.hands).designPhotos).toHaveLength(1);
    expect(itemOf(up.body.data, b.feet).designPhotos).toHaveLength(0);
    expect((await upload(ana, photosUrl(b, b.feet), JPG, 'pies.jpg')).status).toBe(201);

    const rows = await db().appointmentDesignPhoto.findMany({ where: { appointmentId: b.id } });
    expect(rows).toHaveLength(2);
    const handsRow = rows.find((r) => r.appointmentItemId === b.hands)!;
    expect(handsRow.storagePath).toMatch(new RegExp(`^${b.id}/${b.hands}/[0-9a-f-]{36}\\.png$`));
    expect(rows.find((r) => r.appointmentItemId === b.feet)!.storagePath).toMatch(/\.jpg$/);
    expect((await designs().read(handsRow.storagePath))!.bytes.equals(PNG)).toBe(true);

    // La ruta interna nunca sale; la URL firmada sí (en local, data URI)
    const mine = (await request(app).get(`${API}/my-appointments`).set(bearer(ana.token))).body.data[0];
    const handsPhoto = itemOf(mine, b.hands).designPhotos[0];
    expect(handsPhoto.url).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(mine)).not.toContain('storagePath');

    const detail = await request(app).get(`${API}/appointments/${b.id}`).set(bearer(ana.token));
    expect(itemOf(detail.body.data, b.feet).designPhotos).toHaveLength(1);

    const mani = await loginManicurist();
    const date = (await db().appointment.findUniqueOrThrow({ where: { id: b.id } })).startAt;
    const agenda = await request(app).get(`${API}/appointments`).set(bearer(mani.token));
    const staffView = (agenda.body.data as Array<{ id: string; items: PresentedItem[] }>).find((a) => a.id === b.id)!;
    expect(itemOf(staffView, b.hands).designPhotos[0].url).toMatch(/^data:image\/png/);
    const admin = await loginAdmin();
    const adminDay = await request(app)
      .get(`${API}/admin/appointments`)
      .query({ from: date.toISOString().slice(0, 10), to: date.toISOString().slice(0, 10) })
      .set(bearer(admin.token));
    expect(adminDay.status).toBe(200);
    expect(itemOf((adminDay.body.data as Array<{ id: string; items: PresentedItem[] }>).find((a) => a.id === b.id)!, b.feet).designPhotos).toHaveLength(1);
  });

  it('carrito con 3 fotos en manos + 3 en pies: se guardan las 6, cada una en su ítem, con su nota y opción', async () => {
    const b = await book(ana);
    // Mismo orden que la app (designTasksFor): nota/opción y luego fotos, servicio por servicio
    const note = (item: string, body: object) =>
      request(app).patch(`${API}/appointments/${b.id}/items/${item}/design-note`).set(bearer(ana.token)).send(body);
    expect((await note(b.hands, { designNote: 'una combinación entre ellas', designPreference: 'WITH_CHANGES' })).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await upload(ana, photosUrl(b, b.hands), JPG, `manos-${i}.jpg`)).status).toBe(201);
    expect((await note(b.feet, { designNote: null, designPreference: 'AS_PHOTO' })).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await upload(ana, photosUrl(b, b.feet), JPG, `pies-${i}.jpg`)).status).toBe(201);

    // 6 en la cita, 3 por ítem: el límite nunca suma servicios distintos
    expect(await db().appointmentDesignPhoto.count({ where: { appointmentId: b.id } })).toBe(6);
    expect(await db().appointmentDesignPhoto.count({ where: { appointmentItemId: b.hands } })).toBe(3);
    expect(await db().appointmentDesignPhoto.count({ where: { appointmentItemId: b.feet } })).toBe(3);
    expect(designs().paths().filter((x) => x.startsWith(`${b.id}/${b.hands}/`))).toHaveLength(3);
    expect(designs().paths().filter((x) => x.startsWith(`${b.id}/${b.feet}/`))).toHaveLength(3);

    const mani = await loginManicurist();
    const staff = await request(app).get(`${API}/appointments/${b.id}`).set(bearer(mani.token));
    expect(itemOf(staff.body.data, b.hands)).toMatchObject({ designNote: 'una combinación entre ellas', designPreference: 'WITH_CHANGES' });
    expect(itemOf(staff.body.data, b.hands).designPhotos).toHaveLength(3);
    expect(itemOf(staff.body.data, b.feet)).toMatchObject({ designNote: null, designPreference: 'AS_PHOTO' });
    expect(itemOf(staff.body.data, b.feet).designPhotos).toHaveLength(3);

    // 4.ª foto en el mismo servicio → 422 (en cualquiera de los dos)
    for (const item of [b.hands, b.feet]) {
      const fourth = await upload(ana, photosUrl(b, item), JPG, 'cuarta.jpg');
      expect(fourth.status).toBe(422);
      expect(fourth.body.error.message).toBe('Máximo 3 fotos por servicio.');
    }
    expect(await db().appointmentDesignPhoto.count({ where: { appointmentId: b.id } })).toBe(6);
  });

  it('multipart como lo arma la app (expo/fetch con File: nombre, tipo y fin con CRLF) se acepta', async () => {
    const b = await book(ana);
    const boundary = '----ExpoFetchBoundary7MA4YWxkTrZu0gW';
    // Mismo formato que convertFormDataAsync de expo/fetch: encabezados en minúscula, CRLF y cierre "--boundary--\r\n"
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\ncontent-disposition: form-data; name="photo"; filename="b3f1c2.jpg"\r\ncontent-type: image/jpeg\r\n\r\n`,
      ),
      JPG,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await request(app)
      .post(photosUrl(b, b.hands))
      .set(bearer(ana.token))
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(body);
    expect(res.status).toBe(201);
    expect(itemOf(res.body.data, b.hands).designPhotos).toHaveLength(1);
  });

  it('otra clienta no ve, no sube ni borra; staff no sube (403); servicio de otra cita → 404', async () => {
    const b = await book(ana);
    const up = await upload(ana, photosUrl(b, b.hands));
    const photoId = itemOf(up.body.data, b.hands).designPhotos[0].id;

    const eva = await registerClient('eva.diseno@test.com');
    expect((await request(app).get(`${API}/appointments/${b.id}`).set(bearer(eva.token))).status).toBe(404);
    const evaMine = await request(app).get(`${API}/my-appointments`).set(bearer(eva.token));
    expect(evaMine.body.data).toHaveLength(0);
    expect((await upload(eva, photosUrl(b, b.hands))).status).toBe(404);
    expect((await request(app).delete(`${photosUrl(b, b.hands)}/${photoId}`).set(bearer(eva.token))).status).toBe(404);
    expect(
      (await request(app).patch(`${API}/appointments/${b.id}/items/${b.hands}/design-note`).set(bearer(eva.token)).send({ designNote: 'x' })).status,
    ).toBe(404);

    const mani = await loginManicurist();
    expect((await upload(mani, photosUrl(b, b.hands))).status).toBe(403);
    expect((await request(app).post(photosUrl(b, b.hands)).attach('photo', PNG, 'a.png')).status).toBe(401);

    // Un itemId de otra cita (aunque sea de la misma dueña) o inventado → 404
    const other = await book(ana, futureWorkingDate(5), '14:00');
    expect((await upload(ana, photosUrl(b, other.hands))).status).toBe(404);
    expect((await upload(ana, `${API}/appointments/${b.id}/items/no-existe/design-photos`)).status).toBe(404);
    expect(await db().appointmentDesignPhoto.count()).toBe(1);
    expect(designs().paths()).toHaveLength(1);
  });

  it('máximo 3 fotos por servicio (la 4.ª → 422), también con subidas simultáneas', async () => {
    const b = await book(ana);
    for (let i = 0; i < 3; i++) expect((await upload(ana, photosUrl(b, b.hands))).status).toBe(201);
    const fourth = await upload(ana, photosUrl(b, b.hands));
    expect(fourth.status).toBe(422);
    expect(fourth.body.error.message).toMatch(/3 fotos/);
    // El otro servicio tiene su propio cupo
    expect((await upload(ana, photosUrl(b, b.feet))).status).toBe(201);

    // Simultáneas: 6 a la vez sobre un servicio vacío → solo 3 quedan, y sin archivos huérfanos
    const c = await book(ana, futureWorkingDate(5), '14:00');
    const results = await Promise.all(Array.from({ length: 6 }, () => upload(ana, photosUrl(c, c.hands))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(3);
    expect(await db().appointmentDesignPhoto.count({ where: { appointmentItemId: c.hands } })).toBe(3);
    expect(designs().paths().filter((p) => p.startsWith(`${c.id}/`))).toHaveLength(3);
  });

  it('tipo o tamaño inválido → 422, sin subir nada', async () => {
    const b = await book(ana);
    const pdf = await upload(ana, photosUrl(b, b.hands), Buffer.from('%PDF-1.7 no es imagen'), 'x.png');
    expect(pdf.status).toBe(422);
    expect(pdf.body.error.message).toMatch(/JPG, PNG o WebP/);

    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const tooBig = await upload(ana, photosUrl(b, b.hands), big);
    expect(tooBig.status).toBe(422);
    expect(tooBig.body.error.message).toMatch(/5 MB/);

    const huge = await upload(ana, photosUrl(b, b.hands), Buffer.alloc(7 * 1024 * 1024, 1));
    expect(huge.status).toBe(422);

    const asJson = await request(app).post(photosUrl(b, b.hands)).set(bearer(ana.token)).send({ photo: FAKE_VOUCHER });
    expect(asJson.status).toBe(422);
    const wrongField = await request(app).post(photosUrl(b, b.hands)).set(bearer(ana.token)).attach('imagen', PNG, 'a.png');
    expect(wrongField.status).toBe(422);

    expect(await db().appointmentDesignPhoto.count()).toBe(0);
    expect(designs().paths()).toHaveLength(0);
  });

  it('borrar una foto la quita de la BD y del Storage; la nota se guarda, se limita a 300 y se borra', async () => {
    const b = await book(ana);
    const first = await upload(ana, photosUrl(b, b.hands));
    await upload(ana, photosUrl(b, b.hands));
    const photo = itemOf(first.body.data, b.hands).designPhotos[0];
    const row = await db().appointmentDesignPhoto.findUniqueOrThrow({ where: { id: photo.id } });
    expect(await designs().read(row.storagePath)).not.toBeNull();

    // La foto de un servicio no se borra pidiéndola desde otro
    expect((await request(app).delete(`${photosUrl(b, b.feet)}/${photo.id}`).set(bearer(ana.token))).status).toBe(404);

    const del = await request(app).delete(`${photosUrl(b, b.hands)}/${photo.id}`).set(bearer(ana.token));
    expect(del.status).toBe(200);
    expect(itemOf(del.body.data, b.hands).designPhotos.map((p: { id: string }) => p.id)).not.toContain(photo.id);
    expect(await db().appointmentDesignPhoto.findUnique({ where: { id: photo.id } })).toBeNull();
    expect(await designs().read(row.storagePath)).toBeNull();
    expect((await request(app).delete(`${photosUrl(b, b.hands)}/${photo.id}`).set(bearer(ana.token))).status).toBe(404);

    const noteUrl = `${API}/appointments/${b.id}/items/${b.feet}/design-note`;
    const saved = await request(app).patch(noteUrl).set(bearer(ana.token)).send({ designNote: '  Francesa nude, puntas blancas  ' });
    expect(saved.status).toBe(200);
    expect(itemOf(saved.body.data, b.feet).designNote).toBe('Francesa nude, puntas blancas');
    expect(itemOf(saved.body.data, b.hands).designNote).toBeNull();
    const mani = await loginManicurist();
    const staff = await request(app).get(`${API}/appointments/${b.id}`).set(bearer(mani.token));
    expect(itemOf(staff.body.data, b.feet).designNote).toBe('Francesa nude, puntas blancas');

    expect((await request(app).patch(noteUrl).set(bearer(ana.token)).send({ designNote: 'x'.repeat(301) })).status).toBe(422);
    expect((await request(app).patch(noteUrl).set(bearer(ana.token)).send({ designNote: 'x'.repeat(300) })).status).toBe(200);
    expect((await request(app).patch(noteUrl).set(bearer(ana.token)).send({ designNote: 'x', extra: 1 })).status).toBe(422);
    const cleared = await request(app).patch(noteUrl).set(bearer(ana.token)).send({ designNote: '' });
    expect(itemOf(cleared.body.data, b.feet).designNote).toBeNull();
  });

  it('fase 4.6: preferencia "igual a la foto" / "con cambios" junto a la nota; se ve en la agenda', async () => {
    const b = await book(ana);
    const created = await request(app).get(`${API}/appointments/${b.id}`).set(bearer(ana.token));
    expect(itemOf(created.body.data, b.hands).designPreference).toBeNull();
    const noteUrl = (item: string) => `${API}/appointments/${b.id}/items/${item}/design-note`;

    const both = await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send({ designPreference: 'WITH_CHANGES', designNote: 'Otro color, sin piedras' });
    expect(both.status).toBe(200);
    expect(itemOf(both.body.data, b.hands)).toMatchObject({ designPreference: 'WITH_CHANGES', designNote: 'Otro color, sin piedras' });
    expect(itemOf(both.body.data, b.feet).designPreference).toBeNull();

    // Solo la preferencia: la nota no cambia
    const onlyPref = await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send({ designPreference: 'AS_PHOTO' });
    expect(itemOf(onlyPref.body.data, b.hands)).toMatchObject({ designPreference: 'AS_PHOTO', designNote: 'Otro color, sin piedras' });
    // Solo la nota (como en la fase 4.5): la preferencia no cambia
    const onlyNote = await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send({ designNote: 'Igual, pero corto' });
    expect(itemOf(onlyNote.body.data, b.hands)).toMatchObject({ designPreference: 'AS_PHOTO', designNote: 'Igual, pero corto' });

    // Valores inválidos → 422 (y nada cambia)
    for (const body of [{ designPreference: 'IGUAL' }, { designPreference: 'as_photo' }, { designPreference: 1 }, {}, { designPreference: 'AS_PHOTO', extra: true }]) {
      expect((await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send(body)).status).toBe(422);
    }
    expect((await db().appointmentItem.findUniqueOrThrow({ where: { id: b.hands } })).designPreference).toBe('AS_PHOTO');

    // Otra clienta → 404; staff → 403
    const eva = await registerClient('eva.pref@test.com');
    expect((await request(app).patch(noteUrl(b.hands)).set(bearer(eva.token)).send({ designPreference: 'WITH_CHANGES' })).status).toBe(404);
    const mani = await loginManicurist();
    expect((await request(app).patch(noteUrl(b.hands)).set(bearer(mani.token)).send({ designPreference: 'WITH_CHANGES' })).status).toBe(403);

    // La agenda del staff y Mis citas la muestran
    const agenda = (await request(app).get(`${API}/appointments`).set(bearer(mani.token))).body.data as Array<{ id: string; items: PresentedItem[] }>;
    expect(itemOf(agenda.find((a) => a.id === b.id)!, b.hands).designPreference).toBe('AS_PHOTO');
    const mine = (await request(app).get(`${API}/my-appointments`).set(bearer(ana.token))).body.data[0];
    expect(itemOf(mine, b.hands).designPreference).toBe('AS_PHOTO');

    // Se puede quitar (null)
    const cleared = await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send({ designPreference: null });
    expect(itemOf(cleared.body.data, b.hands).designPreference).toBeNull();

    // Cita ya empezada → 409 DESIGN_LOCKED
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = (await db().appointment.findUniqueOrThrow({ where: { id: b.id } })).startAt;
    vi.setSystemTime(new Date(start.getTime() + 60_000));
    ana = await login('ana.diseno@test.com', 'password123');
    const late = await request(app).patch(noteUrl(b.hands)).set(bearer(ana.token)).send({ designPreference: 'AS_PHOTO' });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('DESIGN_LOCKED');
  });

  it('cita ya empezada, cancelada o vencida → 409 (subir, borrar y nota); las fotos siguen visibles', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    const b = await book(ana);
    const up = await upload(ana, photosUrl(b, b.hands));
    const photoId = itemOf(up.body.data, b.hands).designPhotos[0].id;
    const admin = await loginAdmin();
    await request(app).post(`${API}/appointments/${b.id}/voucher`).set(bearer(ana.token)).send({ voucherData: FAKE_VOUCHER });
    expect((await request(app).post(`${API}/admin/appointments/${b.id}/approve`).set(bearer(admin.token))).status).toBe(200);
    // Confirmada y sin empezar: aún se puede
    expect((await upload(ana, photosUrl(b, b.hands))).status).toBe(201);

    const start = (await db().appointment.findUniqueOrThrow({ where: { id: b.id } })).startAt;
    vi.setSystemTime(new Date(start.getTime() + 60_000)); // ya empezó
    ana = await login('ana.diseno@test.com', 'password123'); // el token anterior venció con el salto de días
    const late = await upload(ana, photosUrl(b, b.hands));
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('DESIGN_LOCKED');
    expect((await request(app).delete(`${photosUrl(b, b.hands)}/${photoId}`).set(bearer(ana.token))).status).toBe(409);
    expect(
      (await request(app).patch(`${API}/appointments/${b.id}/items/${b.hands}/design-note`).set(bearer(ana.token)).send({ designNote: 'x' })).status,
    ).toBe(409);
    const mine = (await request(app).get(`${API}/my-appointments`).set(bearer(ana.token))).body.data[0];
    expect(itemOf(mine, b.hands).designPhotos).toHaveLength(2);
    vi.useRealTimers();

    // Cancelada (antes de empezar) → 409
    const c = await book(ana, futureWorkingDate(5), '14:00');
    await request(app).post(`${API}/my-appointments/${c.id}/cancel`).set(bearer(ana.token)).send({});
    expect((await upload(ana, photosUrl(c, c.feet))).status).toBe(409);
    expect(designs().paths().filter((p) => p.startsWith(`${c.id}/`))).toHaveLength(0);
  });
});

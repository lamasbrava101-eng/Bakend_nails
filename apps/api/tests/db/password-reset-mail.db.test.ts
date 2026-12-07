/**
 * Recuperación de contraseña con correo real (Mailjet o Resend), sin salir a la red:
 * el fetch se reemplaza por uno falso. Código de 6 dígitos, 15 min y uso único.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { app, API, registerClient, resetData } from '../helpers.js';
import { getPrisma } from '../../src/db/prisma.js';
import { env } from '../../src/config/env.js';

const MAIL_VARS = ['BREVO_API_KEY', 'MAILJET_API_KEY', 'MAILJET_SECRET_KEY', 'RESEND_API_KEY', 'SMTP_HOST', 'MAIL_FROM', 'MAIL_FROM_NAME', 'EXPOSE_RESET_TOKEN'] as const;
const GENERIC = 'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.';

type Sent = { url: string; auth: string; body: Record<string, unknown> };

describe('Recuperar contraseña: correo con Mailjet / Resend y códigos', () => {
  const saved: Record<string, string | undefined> = {};
  const savedNodeEnv = env.nodeEnv;
  let sent: Sent[];
  let resendStatus: number;
  /** Respuesta de Mailjet; null = la de éxito. */
  let mailjetReply: { status: number; body: unknown } | null;

  beforeEach(async () => {
    await resetData();
    for (const k of MAIL_VARS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    sent = [];
    resendStatus = 200;
    mailjetReply = null;
    // Solo se interceptan las API de correo; supertest no usa fetch.
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      sent.push({ url: String(url), auth, body: JSON.parse(String(init?.body ?? '{}')) });
      if (String(url).startsWith('https://api.mailjet.com/')) {
        const reply = mailjetReply ?? {
          status: 200,
          body: { Messages: [{ Status: 'success', To: [{ MessageID: 1 }] }] },
        };
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
      }
      return new Response(
        resendStatus === 200
          ? JSON.stringify({ id: 'email_1' })
          : JSON.stringify({ message: 'You can only send testing emails to your own email address (duena@ejemplo.com).' }),
        { status: resendStatus, headers: { 'content-type': 'application/json' } },
      );
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    env.nodeEnv = savedNodeEnv;
    for (const k of MAIL_VARS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  function asProductionWithResend() {
    env.nodeEnv = 'production';
    process.env.RESEND_API_KEY = ' re_test_clave_falsa ';
    process.env.MAIL_FROM = 'onboarding@resend.dev';
    process.env.MAIL_FROM_NAME = 'Nb_nails';
  }

  function asProductionWithMailjet() {
    env.nodeEnv = 'production';
    process.env.MAILJET_API_KEY = ' mj_publica_falsa ';
    process.env.MAILJET_SECRET_KEY = 'mj_secreta_falsa';
    process.env.MAIL_FROM = 'nbnails.salon@gmail.com';
    process.env.MAIL_FROM_NAME = 'Nb_nails';
  }

  it('producción con Mailjet: envía a cualquier clienta desde el remitente verificado y el código funciona', async () => {
    await registerClient('clienta@test.com');
    asProductionWithMailjet();
    const logs = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const res = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'clienta@test.com' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ message: GENERIC });

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.mailjet.com/v3.1/send');
    expect(sent[0].auth).toBe(`Basic ${Buffer.from('mj_publica_falsa:mj_secreta_falsa').toString('base64')}`);
    const msg = (sent[0].body.Messages as Record<string, unknown>[])[0];
    expect(msg.From).toEqual({ Email: 'nbnails.salon@gmail.com', Name: 'Nb_nails' });
    expect(msg.To).toEqual([{ Email: 'clienta@test.com' }]);
    expect(String(msg.HTMLPart)).toContain('Nb_nails');
    const code = String(msg.Subject).match(/^(\d{6}) es tu código/)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    expect(logs.mock.calls.map((c) => c.join(' ')).join('\n')).toContain('[mailer] Correo enviado con mailjet.');

    const ok = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'clienta@test.com', token: code, password: 'Nueva1234' });
    expect(ok.status).toBe(200);
  });

  it('orden: Brevo → Mailjet → Resend (con Mailjet y Resend configurados se usa Mailjet)', async () => {
    await registerClient('orden@test.com');
    asProductionWithMailjet();
    process.env.RESEND_API_KEY = 're_test_clave_falsa';
    await request(app).post(`${API}/auth/forgot-password`).send({ email: 'orden@test.com' });
    expect(sent.map((s) => s.url)).toEqual(['https://api.mailjet.com/v3.1/send']);

    process.env.BREVO_API_KEY = 'xkeysib-falsa';
    sent = [];
    await request(app).post(`${API}/auth/forgot-password`).send({ email: 'orden@test.com' });
    expect(sent.map((s) => s.url)).toEqual(['https://api.brevo.com/v3/smtp/email']);
  });

  it('Mailjet rechaza el envío: misma respuesta genérica y el log dice el motivo sin correos ni claves', async () => {
    await registerClient('rechazo@test.com');
    asProductionWithMailjet();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // 401: claves equivocadas
    mailjetReply = { status: 401, body: { ErrorMessage: 'API key authentication/authorization failure' } };
    const r401 = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'rechazo@test.com' });
    // 200 con Status "error": p. ej. remitente sin verificar (Mailjet cita el correo en el error)
    mailjetReply = {
      status: 200,
      body: { Messages: [{ Status: 'error', Errors: [{ ErrorMessage: 'Sender nbnails.salon@gmail.com is not validated' }] }] },
    };
    const rErr = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'rechazo@test.com' });
    for (const r of [r401, rErr]) {
      expect(r.status).toBe(200);
      expect(r.body.data).toEqual({ message: GENERIC });
    }

    const log = errors.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(log).toContain('[mailer] Falló el envío con mailjet: Mailjet respondió 401');
    expect(log).toContain('[mailer] Falló el envío con mailjet: Mailjet no confirmó el envío');
    expect(log).toContain('is not validated');
    expect(log).not.toMatch(/@/);
    expect(log).not.toContain('mj_secreta_falsa');
    expect(log).not.toContain('mj_publica_falsa');
  });

  it('Mailjet con una sola clave: no llama a la API y el log dice que falta la otra', async () => {
    await registerClient('unaclave@test.com');
    env.nodeEnv = 'production';
    process.env.MAILJET_API_KEY = 'mj_publica_falsa';
    process.env.MAIL_FROM = 'nbnails.salon@gmail.com';
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'unaclave@test.com' });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(0);
    expect(errors.mock.calls.map((c) => c.join(' ')).join('\n')).toContain('falta MAILJET_API_KEY o MAILJET_SECRET_KEY');
  });

  it('producción con Resend: envía el código de 6 dígitos desde onboarding@resend.dev y no lo expone', async () => {
    await registerClient('olvido@test.com');
    asProductionWithResend();
    const res = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'olvido@test.com' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ message: GENERIC }); // sin resetToken en producción

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.resend.com/emails');
    expect(sent[0].body.from).toBe('Nb_nails <onboarding@resend.dev>');
    expect(sent[0].body.to).toEqual(['olvido@test.com']);
    const code = String(sent[0].body.subject).match(/^(\d{6}) es tu código/)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    expect(String(sent[0].body.text)).toContain('Vence en 15 minutos');

    // El código del correo sirve una vez
    const ok = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'olvido@test.com', token: code, password: 'Nueva1234' });
    expect(ok.status).toBe(200);
    const again = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'olvido@test.com', token: code, password: 'Otra12345' });
    expect(again.status).toBe(400);
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'olvido@test.com', password: 'Nueva1234' });
    expect(login.status).toBe(200);
  });

  it('Resend rechaza el envío (sin dominio, otro destinatario): misma respuesta y el log no lleva correos', async () => {
    await registerClient('clienta@test.com');
    asProductionWithResend();
    resendStatus = 403;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const registered = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'clienta@test.com' });
    const unknown = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'nadie@test.com' });
    // Igual para un correo registrado y uno que no existe: no revela quién tiene cuenta
    expect(registered.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(registered.body).toEqual(unknown.body);

    const log = errors.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(log).toContain('[mailer] Falló el envío con resend');
    expect(log).toContain('403');
    expect(log).not.toMatch(/@/);
  });

  it('producción sin proveedor de correo: 503 MAIL_UNAVAILABLE con mensaje claro, igual exista o no el correo', async () => {
    await registerClient('sinmail@test.com');
    env.nodeEnv = 'production';
    const registered = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'sinmail@test.com' });
    const unknown = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'nadie@test.com' });
    for (const res of [registered, unknown]) {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('MAIL_UNAVAILABLE');
      expect(res.body.error.message).toMatch(/No pudimos enviar el correo/);
    }
    // No se creó ningún código que nadie va a recibir
    expect(await getPrisma().passwordResetToken.count()).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('el código vence a los 15 minutos', async () => {
    await registerClient('vence@test.com');
    const before = Date.now();
    const forgot = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'vence@test.com' });
    const code = forgot.body.data.resetToken as string;

    const row = await getPrisma().passwordResetToken.findFirstOrThrow({ where: { user: { email: 'vence@test.com' } } });
    const minutes = (row.expiresAt.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(14.9);
    expect(minutes).toBeLessThan(15.1);

    // Ya vencido -> 400 y la contraseña no cambia
    await getPrisma().passwordResetToken.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await request(app)
      .post(`${API}/auth/reset-password`)
      .send({ email: 'vence@test.com', token: code, password: 'Nueva1234' });
    expect(late.status).toBe(400);
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'vence@test.com', password: 'password123' });
    expect(login.status).toBe(200);
  });
});

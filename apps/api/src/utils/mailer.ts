import nodemailer from 'nodemailer';

/**
 * Envío de correos. Render (plan Free) bloquea los puertos SMTP, así que se prefieren APIs HTTPS.
 * Se usa el primer proveedor configurado: Brevo → Mailjet → Resend → SMTP. Sin ninguno, no se envía nada.
 *  - BREVO_API_KEY  + MAIL_FROM (remitente verificado en Brevo)
 *  - MAILJET_API_KEY + MAILJET_SECRET_KEY + MAIL_FROM (producción: Mailjet, plan Free 200/día).
 *    MAIL_FROM es un correo verificado como remitente en Mailjet (p. ej. un Gmail): envía a cualquier
 *    destinatario sin dominio propio, aunque desde @gmail.com es más probable que caiga en spam.
 *  - RESEND_API_KEY + MAIL_FROM. Sin dominio propio verificado,
 *    MAIL_FROM=onboarding@resend.dev y Resend SOLO entrega al correo dueño de la cuenta de Resend;
 *    a cualquier otro destinatario responde 403 y el correo no sale.
 *  - SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS (solo donde SMTP no esté bloqueado)
 */
export interface MailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Si el proveedor no responde en este tiempo se aborta: "Enviar código" no puede quedarse colgado. */
const MAIL_TIMEOUT_MS = 10_000;

function fromAddress(): string {
  // trim: un espacio pegado por error en Render haría que el proveedor rechace el remitente
  return (process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@nailstudio.local').trim();
}

function fromName(): string {
  return (process.env.MAIL_FROM_NAME || 'Nb_nails').trim();
}

async function sendWithBrevo(apiKey: string, mail: MailInput): Promise<void> {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: fromAddress(), name: fromName() },
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      ...(mail.html ? { htmlContent: mail.html } : {}),
    }),
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** Mailjet Send API v3.1: autenticación Basic con la clave de API y la clave secreta. */
async function sendWithMailjet(apiKey: string, secretKey: string, mail: MailInput): Promise<void> {
  if (!apiKey || !secretKey) throw new Error('falta MAILJET_API_KEY o MAILJET_SECRET_KEY (se necesitan las dos)');
  const res = await fetch('https://api.mailjet.com/v3.1/send', {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      Messages: [
        {
          From: { Email: fromAddress(), Name: fromName() },
          To: [{ Email: mail.to }],
          Subject: mail.subject,
          TextPart: mail.text,
          ...(mail.html ? { HTMLPart: mail.html } : {}),
        },
      ],
    }),
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Mailjet respondió ${res.status}: ${body.slice(0, 300)}`);
  // Con 200 Mailjet informa el resultado de cada mensaje en Messages[].Status
  let status: unknown;
  try {
    status = (JSON.parse(body) as { Messages?: { Status?: string }[] }).Messages?.[0]?.Status;
  } catch {
    status = undefined;
  }
  if (status !== 'success') throw new Error(`Mailjet no confirmó el envío: ${body.slice(0, 300)}`);
}

async function sendWithResend(apiKey: string, mail: MailInput): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: `${fromName()} <${fromAddress()}>`,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      ...(mail.html ? { html: mail.html } : {}),
    }),
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Resend respondió ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

async function sendWithSmtp(mail: MailInput): Promise<boolean> {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host) return false;
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass: pass ?? '' } : undefined,
  });
  await transport.sendMail({ from: `${fromName()} <${fromAddress()}>`, ...mail });
  return true;
}

export type MailProvider = 'brevo' | 'mailjet' | 'resend' | 'smtp';

/** Proveedor que se usará (el mismo orden que `sendMail`), o null si no hay ninguno configurado. */
export function mailProvider(): MailProvider | null {
  if (process.env.BREVO_API_KEY?.trim()) return 'brevo';
  // Con una sola de las dos claves también se elige Mailjet: el envío falla y el log dice cuál falta
  if (process.env.MAILJET_API_KEY?.trim() || process.env.MAILJET_SECRET_KEY?.trim()) return 'mailjet';
  if (process.env.RESEND_API_KEY?.trim()) return 'resend';
  if (process.env.SMTP_HOST?.trim()) return 'smtp';
  return null;
}

/** Los proveedores a veces citan correos en sus errores: el log no lleva ninguno (RN-15). */
function redactEmails(text: string): string {
  return text.replace(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi, '[correo]');
}

/** Devuelve true si el correo salió. Nunca lanza: un fallo de correo no debe romper la petición. */
export async function sendMail(mail: MailInput): Promise<boolean> {
  const provider = mailProvider();
  try {
    if (provider === 'brevo') await sendWithBrevo(process.env.BREVO_API_KEY!.trim(), mail);
    else if (provider === 'mailjet')
      await sendWithMailjet((process.env.MAILJET_API_KEY ?? '').trim(), (process.env.MAILJET_SECRET_KEY ?? '').trim(), mail);
    else if (provider === 'resend') await sendWithResend(process.env.RESEND_API_KEY!.trim(), mail);
    else if (provider === 'smtp') await sendWithSmtp(mail);
    else {
      // eslint-disable-next-line no-console
      console.info('[mailer] Sin proveedor de correo configurado (BREVO_API_KEY / MAILJET_API_KEY / RESEND_API_KEY / SMTP_HOST): no se envió.');
      return false;
    }
    // eslint-disable-next-line no-console
    console.info(`[mailer] Correo enviado con ${provider}.`);
    return true;
  } catch (e) {
    // Sin datos de la clienta en el log (RN-15): solo el proveedor y el motivo técnico
    const reason = e instanceof Error ? (e.name === 'TimeoutError' ? `sin respuesta en ${MAIL_TIMEOUT_MS / 1000} s` : e.message) : String(e);
    // eslint-disable-next-line no-console
    console.error(`[mailer] Falló el envío con ${provider}:`, redactEmails(reason));
    return false;
  }
}

export async function sendPasswordResetEmail(to: string, code: string): Promise<boolean> {
  return sendMail({
    to,
    subject: `${code} es tu código para recuperar tu contraseña - Nb_nails`,
    text:
      `Tu código para crear una nueva contraseña en Nb_nails es: ${code}\n\n` +
      'Vence en 15 minutos y solo se puede usar una vez.\n' +
      'Si no solicitaste este cambio, ignora este mensaje: tu contraseña sigue igual.',
    html:
      '<div style="font-family:Arial,sans-serif;color:#3E2723;max-width:420px">' +
      '<p>Tu código para crear una nueva contraseña en <b>Nb_nails</b> es:</p>' +
      `<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0;color:#C59B76">${code}</p>` +
      '<p>Vence en 15 minutos y solo se puede usar una vez.</p>' +
      '<p style="color:#8D6E63;font-size:13px">Si no solicitaste este cambio, ignora este mensaje: tu contraseña sigue igual.</p>' +
      '</div>',
  });
}

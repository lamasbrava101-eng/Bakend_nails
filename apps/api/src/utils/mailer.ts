import nodemailer from 'nodemailer';

/**
 * Envío de correos. Render (plan Free) bloquea los puertos SMTP, así que se prefieren APIs HTTPS.
 * Se usa el primer proveedor configurado: Brevo → Resend → SMTP. Sin ninguno, no se envía nada.
 *  - BREVO_API_KEY  + MAIL_FROM (remitente verificado en Brevo)
 *  - RESEND_API_KEY + MAIL_FROM (dominio verificado en Resend)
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
  return process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@nailstudio.local';
}

function fromName(): string {
  return process.env.MAIL_FROM_NAME || 'Nb_nails';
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

/** Devuelve true si el correo salió. Nunca lanza: un fallo de correo no debe romper la petición. */
export async function sendMail(mail: MailInput): Promise<boolean> {
  try {
    if (process.env.BREVO_API_KEY) {
      await sendWithBrevo(process.env.BREVO_API_KEY, mail);
      return true;
    }
    if (process.env.RESEND_API_KEY) {
      await sendWithResend(process.env.RESEND_API_KEY, mail);
      return true;
    }
    if (await sendWithSmtp(mail)) return true;
    // eslint-disable-next-line no-console
    console.info('[mailer] Sin proveedor de correo configurado (BREVO_API_KEY / RESEND_API_KEY / SMTP_HOST): no se envió.');
    return false;
  } catch (e) {
    // Sin datos de la clienta en el log (RN-15): solo el motivo técnico
    // eslint-disable-next-line no-console
    console.error('[mailer] Falló el envío:', e instanceof Error ? e.message : e);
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

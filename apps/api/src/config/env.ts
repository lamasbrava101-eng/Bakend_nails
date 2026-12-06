import dotenv from 'dotenv';

dotenv.config();

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') {
    throw new Error(`Missing required env var: ${name}`);
  }
  return v;
}

function parseBool(v: string | undefined): boolean {
  return v === 'true' || v === '1';
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  jwtSecret: required('JWT_SECRET', 'dev-secret-change-me-please-32-chars-min'),
  jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES ?? '15m',
  refreshExpiresDays: Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS ?? 7),
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 10),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cookieSecure: parseBool(process.env.COOKIE_SECURE),
  cookieSameSite: (process.env.COOKIE_SAME_SITE ?? 'lax') as 'lax' | 'strict' | 'none',
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  trustProxy: parseBool(process.env.TRUST_PROXY),
};
function clampInt(v: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/**
 * Comprobantes de depósito (P5). Las claves de Supabase viven SOLO aquí (nunca en la app ni en la web).
 *  - supabase: bucket privado en Supabase Storage (obligatorio en producción).
 *  - local:    disco (VOUCHER_LOCAL_DIR) o memoria si no hay carpeta; solo desarrollo y pruebas.
 */
export const voucherEnv = {
  driver: (process.env.VOUCHER_STORAGE ?? (process.env.SUPABASE_URL ? 'supabase' : 'local')) as 'supabase' | 'local',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  bucket: process.env.SUPABASE_VOUCHER_BUCKET ?? 'vouchers',
  /** Vida de las URL firmadas: 10–15 min (decisión P5). Se acota a [60, 900] s. */
  signedUrlTtlSec: clampInt(process.env.VOUCHER_SIGNED_URL_TTL, 900, 60, 900),
  /** Tamaño máximo de la imagen ya decodificada. */
  maxBytes: clampInt(process.env.VOUCHER_MAX_BYTES, 5 * 1024 * 1024, 1024, 8 * 1024 * 1024),
  localDir: process.env.VOUCHER_LOCAL_DIR ?? '',
};

/**
 * Fotos del diseño por servicio (fase 4.5): mismo proveedor, claves y vida de URL firmadas que los comprobantes,
 * en otro bucket privado. En local (VOUCHER_LOCAL_DIR) van a la subcarpeta "designs".
 */
export const designEnv = {
  bucket: process.env.SUPABASE_DESIGN_BUCKET ?? 'designs',
  /** Máximo de fotos por servicio de una cita. */
  maxPerItem: 3,
  /** Tamaño máximo de cada foto. */
  maxBytes: 5 * 1024 * 1024,
  /** Largo máximo de la nota para la manicurista. */
  noteMaxChars: 300,
};

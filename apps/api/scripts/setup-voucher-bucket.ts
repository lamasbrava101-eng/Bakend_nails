/**
 * `npm run storage:setup` — crea (o corrige) el bucket PRIVADO de comprobantes en Supabase Storage.
 * Idempotente. Defensa en profundidad: además de la validación de la API, el bucket solo acepta
 * JPG/PNG/WebP y el tamaño máximo configurado.
 *
 * Requiere en el .env de la API: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (nunca en la app ni en la web).
 * Ejecutar primero contra un proyecto de desarrollo, nunca probar contra producción.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { voucherEnv } from '../src/config/env.js';

const options = {
  public: false,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  fileSizeLimit: voucherEnv.maxBytes,
};

if (!voucherEnv.supabaseUrl || !voucherEnv.supabaseServiceRoleKey) {
  console.error('Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en el .env de la API.');
  process.exit(1);
}

const supabase = createClient(voucherEnv.supabaseUrl, voucherEnv.supabaseServiceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: existing } = await supabase.storage.getBucket(voucherEnv.bucket);
const { error } = existing
  ? await supabase.storage.updateBucket(voucherEnv.bucket, options)
  : await supabase.storage.createBucket(voucherEnv.bucket, options);

if (error) {
  console.error(`[storage] No se pudo ${existing ? 'actualizar' : 'crear'} el bucket "${voucherEnv.bucket}": ${error.message}`);
  process.exit(1);
}
console.log(`[storage] Bucket "${voucherEnv.bucket}" ${existing ? 'actualizado' : 'creado'}: privado, JPG/PNG/WebP, máx. ${options.fileSizeLimit} bytes.`);

/**
 * `npm run storage:setup` — crea (o corrige) los buckets PRIVADOS de Supabase Storage: comprobantes ("vouchers")
 * y fotos del diseño por servicio ("designs", fase 4.5).
 * Idempotente. Defensa en profundidad: además de la validación de la API, el bucket solo acepta
 * JPG/PNG/WebP y el tamaño máximo configurado.
 *
 * Requiere en el .env de la API: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (nunca en la app ni en la web).
 * Ejecutar primero contra un proyecto de desarrollo, nunca probar contra producción.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { designEnv, voucherEnv } from '../src/config/env.js';

const buckets = [
  { name: voucherEnv.bucket, fileSizeLimit: voucherEnv.maxBytes },
  { name: designEnv.bucket, fileSizeLimit: designEnv.maxBytes },
];

if (!voucherEnv.supabaseUrl || !voucherEnv.supabaseServiceRoleKey) {
  console.error('Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en el .env de la API.');
  process.exit(1);
}

const supabase = createClient(voucherEnv.supabaseUrl, voucherEnv.supabaseServiceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

for (const bucket of buckets) {
  const options = { public: false, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'], fileSizeLimit: bucket.fileSizeLimit };
  const { data: existing } = await supabase.storage.getBucket(bucket.name);
  const { error } = existing
    ? await supabase.storage.updateBucket(bucket.name, options)
    : await supabase.storage.createBucket(bucket.name, options);

  if (error) {
    console.error(`[storage] No se pudo ${existing ? 'actualizar' : 'crear'} el bucket "${bucket.name}": ${error.message}`);
    process.exit(1);
  }
  console.log(`[storage] Bucket "${bucket.name}" ${existing ? 'actualizado' : 'creado'}: privado, JPG/PNG/WebP, máx. ${options.fileSizeLimit} bytes.`);
}

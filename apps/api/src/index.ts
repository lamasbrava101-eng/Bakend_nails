import { createApp } from './app.js';
import { env } from './config/env.js';
import { startScheduler } from './jobs/scheduler.js';
import { seedAll } from './db/seed.js';
import { disconnectPrisma } from './db/prisma.js';

async function main(): Promise<void> {
  // Siembra idempotente (solo crea lo que falta). Falla rápido si la BD no responde.
  const seeded = await seedAll();
  // eslint-disable-next-line no-console
  console.log(`[seed] creados -> usuarias: ${seeded.users}, servicios: ${seeded.services}, efectos: ${seeded.effects}, largos: ${seeded.lengths}, configuración: ${seeded.studioConfig ? "sí" : "no"}`);

  const app = createApp();
  const server = app.listen(env.port, '0.0.0.0', () => {
    // eslint-disable-next-line no-console
    console.log(`NailStudio API listening on port ${env.port}`);
    startScheduler();
  });

  const shutdown = () => {
    server.close(() => {
      void disconnectPrisma().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e: unknown) => {
  // Sin la cadena de conexión ni datos sensibles: solo el tipo de error (RN-15)
  // eslint-disable-next-line no-console
  console.error('[startup] No se pudo iniciar la API:', e instanceof Error ? e.message : e);
  process.exit(1);
});

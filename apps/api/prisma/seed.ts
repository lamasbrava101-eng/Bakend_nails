// `npm run db:seed` / `npx prisma db seed`: siembra idempotente (ver src/db/seed.ts).
import 'dotenv/config';
import { seedAll } from '../src/db/seed.js';
import { disconnectPrisma } from '../src/db/prisma.js';

try {
  const result = await seedAll();
  // Solo conteos: nunca correos ni contraseñas en consola (RN-15)
  console.log(`[seed] creados -> usuarias: ${result.users}, servicios: ${result.services}, efectos: ${result.effects}, largos: ${result.lengths}, configuración: ${result.studioConfig ? "sí" : "no"}`);
} finally {
  await disconnectPrisma();
}

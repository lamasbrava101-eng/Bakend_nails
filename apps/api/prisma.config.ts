// Configuración del CLI de Prisma 7 (migrate, generate, studio).
// La app en ejecución NO usa este archivo: se conecta con el adaptador pg en src/db/prisma.ts.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // Supabase: las migraciones van por la conexión DIRECTA (puerto 5432), no por el pooler (6543).
    // En local (Docker) basta con DATABASE_URL.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  },
});

import { defineConfig } from 'vitest/config';

/**
 * Pruebas contra el Postgres LOCAL de Docker (`npm run db:up`), base nailstudio_test (decisión b).
 * DATABASE_URL y DIRECT_URL se fuerzan aquí para que un .env apuntando a Supabase nunca se use en pruebas.
 */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://nailstudio:nailstudio@localhost:5433/nailstudio_test';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      DIRECT_URL: TEST_DATABASE_URL,
    },
    globalSetup: ['./tests/globalSetup.ts'],
    setupFiles: ['./tests/setup.ts'],
    // Todos los archivos comparten una sola base y la vacían entre casos: deben correr en serie.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});

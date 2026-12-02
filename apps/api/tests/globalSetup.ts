/**
 * Se ejecuta una vez antes de todas las pruebas: aplica las migraciones a la base de PRUEBAS.
 * Requiere el contenedor local: `npm run db:up`.
 */
import { execSync } from 'node:child_process';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://nailstudio:nailstudio@localhost:5433/nailstudio_test';

export function assertTestDatabase(url: string): void {
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Las pruebas solo pueden usar una base cuyo nombre termine en "_test" (recibido: "${dbName}").`);
  }
}

export default function setup(): void {
  assertTestDatabase(TEST_DATABASE_URL);
  try {
    execSync('npx prisma migrate deploy', {
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DIRECT_URL: TEST_DATABASE_URL },
    });
  } catch (e) {
    const out = e instanceof Error && 'stderr' in e ? String((e as { stderr: unknown }).stderr) : String(e);
    throw new Error(
      `No se pudieron aplicar las migraciones a la base de pruebas. ¿Está levantado Postgres? Ejecuta: npm run db:up\n${out}`,
    );
  }
}

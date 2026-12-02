// Cierra el pool de Postgres al terminar cada archivo de pruebas.
import { afterAll } from 'vitest';
import { disconnectPrisma } from '../src/db/prisma.js';

afterAll(async () => {
  await disconnectPrisma();
});

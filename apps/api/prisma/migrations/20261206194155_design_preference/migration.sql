-- Fase 4.6: cómo quiere la clienta el diseño de cada servicio. 100 % ADITIVA: una columna nullable.
-- Generada con `prisma migrate dev --create-only` y completada a mano (CHECK).

-- AlterTable
ALTER TABLE "appointment_items" ADD COLUMN     "design_preference" TEXT;

-- Solo dos valores (o NULL = no eligió). La API valida antes y responde 422.
ALTER TABLE "appointment_items"
  ADD CONSTRAINT "appointment_items_design_preference_chk"
  CHECK ("design_preference" IS NULL OR "design_preference" IN ('AS_PHOTO', 'WITH_CHANGES'));

-- Carrito de servicios, horario de atención y plazo de pago (Fase 2 de feature/carrito).
-- 100 % ADITIVA: no hay DROP, ni renombres, ni borrado de datos. Las columnas viejas
-- (shifts, base_duration_min, catalog_effects.duration_min, nail_lengths.duration_modifier) se conservan.
-- Generada con `prisma migrate dev --create-only` y completada a mano (CHECKs, RLS, datos iniciales).

-- CreateEnum
CREATE TYPE "ServiceArea" AS ENUM ('HANDS', 'FEET');

-- ───────── Citas: rango de duración y plazo de pago (nullable: las citas viejas quedan en NULL) ─────────
ALTER TABLE "appointments" ADD COLUMN     "duration_max_min" INTEGER,
ADD COLUMN     "duration_min_min" INTEGER,
ADD COLUMN     "payment_deadline" TIMESTAMPTZ(3);

-- ───────── Servicios: área y rango de duración ─────────
-- En tres pasos para no fallar con filas existentes: agregar nullable → copiar base_duration_min → NOT NULL.
-- GREATEST(..., 1): si algún servicio tuviera base_duration_min <= 0, el CHECK de abajo no debe hacer fallar el despliegue.
ALTER TABLE "catalog_services" ADD COLUMN     "area" "ServiceArea" NOT NULL DEFAULT 'HANDS',
ADD COLUMN     "duration_max_min" INTEGER,
ADD COLUMN     "duration_min_min" INTEGER;

UPDATE "catalog_services"
   SET "duration_min_min" = GREATEST(COALESCE("base_duration_min", 1), 1),
       "duration_max_min" = GREATEST(COALESCE("base_duration_min", 1), 1);

ALTER TABLE "catalog_services"
  ALTER COLUMN "duration_min_min" SET NOT NULL,
  ALTER COLUMN "duration_max_min" SET NOT NULL,
  ADD CONSTRAINT "catalog_services_duration_range_chk"
    CHECK ("duration_min_min" > 0 AND "duration_min_min" <= "duration_max_min");

-- ───────── Configuración del estudio: horario de atención y agenda ─────────
ALTER TABLE "studio_config" ADD COLUMN     "buffer_min" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "opening_hours" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "payment_window_min" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "slot_interval_min" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "studio_config"
  ADD CONSTRAINT "studio_config_slot_interval_chk" CHECK ("slot_interval_min" IN (15, 30, 60)),
  ADD CONSTRAINT "studio_config_buffer_chk" CHECK ("buffer_min" BETWEEN 0 AND 120),
  ADD CONSTRAINT "studio_config_payment_window_chk" CHECK ("payment_window_min" IN (10, 15, 30));

-- opening_hours inicial: cada día de working_days, del inicio del primer turno activo al fin del último.
-- Si no hay turnos o working_days no es un arreglo, queda '[]' y la API usa lun–sáb 08:00–20:00.
UPDATE "studio_config" c SET "opening_hours" = COALESCE((
  SELECT jsonb_agg(jsonb_build_object('day', d::int, 'open', o.open, 'close', o.close) ORDER BY d::int)
    FROM jsonb_array_elements_text(
           CASE WHEN jsonb_typeof(c."working_days") = 'array' THEN c."working_days" ELSE '[]'::jsonb END
         ) AS d,
         (SELECT min(s->>'start') AS open, max(s->>'end') AS close
            FROM jsonb_array_elements(
                   CASE WHEN jsonb_typeof(c."shifts") = 'array' THEN c."shifts" ELSE '[]'::jsonb END
                 ) AS s
           WHERE COALESCE((s->>'active')::boolean, true)
             AND (s->>'start') ~ '^\d{2}:\d{2}$'
             AND (s->>'end') ~ '^\d{2}:\d{2}$') AS o
   WHERE o.open IS NOT NULL AND d ~ '^[0-6]$'
), '[]'::jsonb);

-- ───────── Servicios de cada cita (carrito) ─────────
-- CreateTable
CREATE TABLE "appointment_items" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "service_name" TEXT NOT NULL,
    "area" "ServiceArea" NOT NULL,
    "length" "NailLengthCode",
    "effect_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "include_removal" BOOLEAN NOT NULL DEFAULT false,
    "price" DECIMAL(10,2) NOT NULL,
    "duration_min_min" INTEGER NOT NULL,
    "duration_max_min" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointment_items_price_chk" CHECK ("price" >= 0),
    CONSTRAINT "appointment_items_duration_chk" CHECK ("duration_min_min" > 0 AND "duration_min_min" <= "duration_max_min"),
    -- El largo de uña solo aplica a manos
    CONSTRAINT "appointment_items_length_hands_chk" CHECK ("area" = 'HANDS' OR "length" IS NULL)
);

-- CreateIndex
CREATE INDEX "appointment_items_appointment_id_sort_order_idx" ON "appointment_items"("appointment_id", "sort_order");

-- CreateIndex (un mismo servicio no se repite en una cita)
CREATE UNIQUE INDEX "appointment_items_appointment_id_service_id_key" ON "appointment_items"("appointment_id", "service_id");

-- CreateIndex
CREATE INDEX "appointments_status_payment_deadline_idx" ON "appointments"("status", "payment_deadline");

-- AddForeignKey
ALTER TABLE "appointment_items" ADD CONSTRAINT "appointment_items_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_items" ADD CONSTRAINT "appointment_items_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "catalog_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Regla del proyecto: toda tabla con RLS activado y sin políticas (la API REST de Supabase no puede leerla).
ALTER TABLE "appointment_items" ENABLE ROW LEVEL SECURITY;

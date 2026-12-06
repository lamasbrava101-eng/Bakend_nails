-- Fase 4.5: fotos del diseño por servicio (inspiración de la clienta) y nota para la manicurista.
-- 100 % ADITIVA: una tabla nueva y una columna nullable. Generada con `prisma migrate dev --create-only`
-- y completada a mano (CHECK, RLS y bucket privado de Storage).

-- AlterTable
ALTER TABLE "appointment_items" ADD COLUMN     "design_note" TEXT;

-- CreateTable
CREATE TABLE "appointment_design_photos" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "appointment_item_id" UUID NOT NULL,
    "storage_path" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_design_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appointment_design_photos_appointment_item_id_sort_order_idx" ON "appointment_design_photos"("appointment_item_id", "sort_order");

-- CreateIndex
CREATE INDEX "appointment_design_photos_appointment_id_idx" ON "appointment_design_photos"("appointment_id");

-- AddForeignKey
ALTER TABLE "appointment_design_photos" ADD CONSTRAINT "appointment_design_photos_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_design_photos" ADD CONSTRAINT "appointment_design_photos_appointment_item_id_fkey" FOREIGN KEY ("appointment_item_id") REFERENCES "appointment_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- La nota se limita a 300 caracteres también en la BD (la API valida antes y responde 422).
ALTER TABLE "appointment_items"
  ADD CONSTRAINT "appointment_items_design_note_len_chk" CHECK ("design_note" IS NULL OR char_length("design_note") <= 300);

-- Como el resto de tablas: RLS activado y sin políticas (solo la API, con su conexión directa, lee y escribe).
ALTER TABLE "appointment_design_photos" ENABLE ROW LEVEL SECURITY;

-- Bucket PRIVADO "designs" en Supabase Storage (JPG/PNG/WebP, 5 MB). Solo existe en Supabase: en el Postgres
-- local de desarrollo y pruebas no hay esquema "storage" y este bloque no hace nada. Si el rol de la migración
-- no tuviera permiso, solo avisa (NOTICE) y no frena el despliegue: el bucket se crea con `npm run storage:setup`.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('designs', 'designs', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
EXCEPTION WHEN others THEN
  RAISE NOTICE 'No se pudo crear el bucket "designs" (%). Ejecuta npm run storage:setup.', SQLERRM;
END
$$;

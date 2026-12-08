-- Finanzas (solo ADMIN): clientas sin cita (WALK_IN) y egresos (EXPENSE).
-- 100 % ADITIVA: una tabla nueva. Generada con `prisma migrate dev --create-only` y completada a mano (CHECK y RLS).

-- CreateTable
CREATE TABLE "finance_entries" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "entry_date" DATE NOT NULL,
    "client_name" TEXT,
    "service_id" UUID,
    "service_name" TEXT,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "finance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_entries_entry_date_idx" ON "finance_entries"("entry_date");

-- AddForeignKey
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "catalog_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Reglas de negocio en la BD (además de Zod en la API)
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_kind_chk" CHECK ("kind" IN ('WALK_IN', 'EXPENSE'));
-- La categoría existe solo (y siempre) en los egresos
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_category_chk" CHECK (
    ("kind" = 'EXPENSE' AND "category" IN ('PURCHASE', 'INVESTMENT', 'FIXED', 'OTHER'))
    OR ("kind" = 'WALK_IN' AND "category" IS NULL)
  );
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_amount_chk" CHECK ("amount" > 0);
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_note_len_chk" CHECK ("note" IS NULL OR char_length("note") <= 300);
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_client_name_len_chk" CHECK ("client_name" IS NULL OR char_length("client_name") <= 120);

-- Como el resto de tablas: RLS activado y sin políticas (solo la API, con su conexión directa, lee y escribe).
ALTER TABLE "finance_entries" ENABLE ROW LEVEL SECURITY;
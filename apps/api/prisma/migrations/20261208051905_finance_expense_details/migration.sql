-- Egresos: qué se compró (item_name), cantidad (quantity) y dónde (store_name).
-- 100 % ADITIVA: columnas NULL. Los egresos guardados antes quedan sin item_name y la app muestra su categoría.
-- RLS ya está activado en finance_entries y cubre las columnas nuevas.
ALTER TABLE "finance_entries" ADD COLUMN     "item_name" TEXT,
ADD COLUMN     "quantity" INTEGER,
ADD COLUMN     "store_name" TEXT;

ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_item_name_len_chk" CHECK ("item_name" IS NULL OR char_length("item_name") BETWEEN 1 AND 120);
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_store_name_len_chk" CHECK ("store_name" IS NULL OR char_length("store_name") <= 120);
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_quantity_chk" CHECK ("quantity" IS NULL OR "quantity" BETWEEN 1 AND 100000);
-- Son datos de egresos: una clienta sin cita no los lleva
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_expense_details_chk" CHECK (
    "kind" = 'EXPENSE' OR ("item_name" IS NULL AND "quantity" IS NULL AND "store_name" IS NULL)
  );
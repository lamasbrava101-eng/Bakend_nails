-- Corrige finance_entries_category_chk: en SQL `NULL IN (...)` da NULL y un CHECK que vale NULL se acepta,
-- así que un egreso SIN categoría pasaba. Ahora la categoría es obligatoria en EXPENSE (IS NOT NULL explícito).
ALTER TABLE "finance_entries" DROP CONSTRAINT "finance_entries_category_chk";
ALTER TABLE "finance_entries"
  ADD CONSTRAINT "finance_entries_category_chk" CHECK (
    ("kind" = 'EXPENSE' AND "category" IS NOT NULL AND "category" IN ('PURCHASE', 'INVESTMENT', 'FIXED', 'OTHER'))
    OR ("kind" = 'WALK_IN' AND "category" IS NULL)
  );
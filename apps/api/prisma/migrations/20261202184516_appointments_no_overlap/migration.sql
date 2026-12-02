-- DropIndex
DROP INDEX "appointment_logs_appointment_id_created_at_idx";

-- AlterTable
ALTER TABLE "appointment_logs" ADD COLUMN     "seq" SERIAL NOT NULL;

-- CreateIndex
CREATE INDEX "appointment_logs_appointment_id_seq_idx" ON "appointment_logs"("appointment_id", "seq");

-- ───────── Añadido a mano: RN-04 en la base de datos ─────────
-- Dos citas ACTIVAS no pueden tener rangos [inicio, fin) que se crucen.
--  · '[)'  -> semiabierto: 11:00–14:00 y 14:00–17:00 NO chocan (RN-04).
--  · WHERE -> solo PENDING_PAYMENT/CONFIRMED participan: al pasar a EXPIRED/CANCELLED/COMPLETED
--             la cita sale del índice y el turno queda libre al instante.
--  · deleted_at IS NULL -> una cita con borrado lógico tampoco bloquea.
-- Es el árbitro final ante reservas simultáneas: la validación previa en la API solo da
-- un error temprano y amable; quien llega primero al INSERT gana y el resto recibe 23P01.
-- (Un solo estudio/manicurista: el rango basta. Con varias manicuristas se añadiría
--  "manicurist_id WITH =" y la extensión btree_gist.)
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (tstzrange("start_at", "end_at", '[)') WITH &&)
  WHERE ("status" IN ('PENDING_PAYMENT', 'CONFIRMED') AND "deleted_at" IS NULL);

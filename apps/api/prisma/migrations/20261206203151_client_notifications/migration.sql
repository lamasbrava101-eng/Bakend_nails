-- Fase 4.7: avisos a la clienta (cita confirmada / comprobante rechazado) y Expo push tokens.
-- 100 % ADITIVA: dos tablas nuevas. Generada con `prisma migrate dev --create-only` y completada a mano (CHECK y RLS).

-- CreateTable
CREATE TABLE "appointment_notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "notified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seen_at" TIMESTAMPTZ(3),
    "push_sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "appointment_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "disabled_at" TIMESTAMPTZ(3),

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appointment_notifications_user_id_seen_at_idx" ON "appointment_notifications"("user_id", "seen_at");

-- CreateIndex
CREATE INDEX "appointment_notifications_appointment_id_idx" ON "appointment_notifications"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_key" ON "push_tokens"("token");

-- CreateIndex
CREATE INDEX "push_tokens_user_id_active_idx" ON "push_tokens"("user_id", "active");

-- AddForeignKey
ALTER TABLE "appointment_notifications" ADD CONSTRAINT "appointment_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_notifications" ADD CONSTRAINT "appointment_notifications_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "appointment_notifications"
  ADD CONSTRAINT "appointment_notifications_kind_chk" CHECK ("kind" IN ('CONFIRMED', 'REJECTED'));
ALTER TABLE "push_tokens"
  ADD CONSTRAINT "push_tokens_platform_chk" CHECK ("platform" IN ('ios', 'android'));

-- Como el resto de tablas: RLS activado y sin políticas (solo la API, con su conexión directa, lee y escribe).
ALTER TABLE "appointment_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_tokens" ENABLE ROW LEVEL SECURITY;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CLIENT', 'MANICURIST', 'ADMIN');

-- CreateEnum
CREATE TYPE "ServiceCategory" AS ENUM ('ACRYLIC', 'SOFT_GEL', 'SEMI_PERMANENT', 'NAIL_ART');

-- CreateEnum
CREATE TYPE "EffectType" AS ENUM ('EFFECT', 'REMOVAL');

-- CreateEnum
CREATE TYPE "NailLengthCode" AS ENUM ('S', 'M', 'L', 'XL');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENT', 'SKIPPED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'CLIENT',
    "first_name" TEXT,
    "last_name" TEXT,
    "phone" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_tech_sheets" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "allergies" TEXT,
    "nail_type" TEXT,
    "preferred_tones" TEXT,
    "photo_url" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "client_tech_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_services" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "ServiceCategory" NOT NULL,
    "description" TEXT,
    "image_url" TEXT,
    "base_price" DECIMAL(10,2) NOT NULL,
    "base_duration_min" INTEGER NOT NULL,
    "removal_price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "removal_duration_min" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "catalog_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_effects" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "EffectType" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "image_url" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "catalog_effects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nail_lengths" (
    "id" UUID NOT NULL,
    "code" "NailLengthCode" NOT NULL,
    "label" TEXT NOT NULL,
    "price_modifier" DECIMAL(10,2) NOT NULL,
    "duration_modifier" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "nail_lengths_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "client_id" UUID,
    "client_name" TEXT NOT NULL,
    "client_phone" TEXT NOT NULL,
    "client_email" TEXT NOT NULL,
    "service_id" UUID NOT NULL,
    "service_name" TEXT NOT NULL,
    "length" "NailLengthCode" NOT NULL,
    "effect_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "include_removal" BOOLEAN NOT NULL DEFAULT false,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "price_total" DECIMAL(10,2) NOT NULL,
    "deposit_amount" DECIMAL(10,2) NOT NULL DEFAULT 5,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "voucher_url" TEXT,
    "voucher_path" TEXT,
    "voucher_uploaded_at" TIMESTAMPTZ(3),
    "reminded_at" TIMESTAMPTZ(3),
    "reminder_1h_sent_at" TIMESTAMPTZ(3),
    "reminder_1h_status" "ReminderStatus",
    "work_notes" TEXT,
    "attended_shift" TEXT,
    "attended_at" TIMESTAMPTZ(3),
    "completed_by_user_id" UUID,
    "completed_by_role" "Role",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_logs" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unit" TEXT NOT NULL,
    "cost" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "purchased_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "critical_threshold" DECIMAL(10,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "deposit_amount" DECIMAL(10,2) NOT NULL DEFAULT 5,
    "recipient_id_number" TEXT NOT NULL DEFAULT '',
    "recipient_email" TEXT NOT NULL DEFAULT '',
    "bank_name" TEXT NOT NULL DEFAULT '',
    "account_holder" TEXT NOT NULL DEFAULT '',
    "account_number" TEXT NOT NULL DEFAULT '',
    "account_type" TEXT NOT NULL DEFAULT '',
    "id_number" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT NOT NULL DEFAULT '',
    "accounts" JSONB NOT NULL DEFAULT '[]',
    "shifts" JSONB NOT NULL DEFAULT '[]',
    "working_days" JSONB NOT NULL DEFAULT '[1, 2, 3, 4, 5, 6]',
    "blocked_dates" JSONB NOT NULL DEFAULT '[]',
    "blocked_slots" JSONB NOT NULL DEFAULT '[]',
    "brand_name" TEXT NOT NULL DEFAULT '',
    "home_welcome_title" TEXT NOT NULL DEFAULT '',
    "home_welcome_subtitle" TEXT NOT NULL DEFAULT '',
    "profile_description" TEXT NOT NULL DEFAULT '',
    "health_notice" TEXT NOT NULL DEFAULT '',
    "punctuality_policy" TEXT NOT NULL DEFAULT '',
    "contact_info" TEXT NOT NULL DEFAULT '',
    "admin_whatsapp_phone" TEXT NOT NULL DEFAULT '',
    "manicurist_whatsapp_phone" TEXT NOT NULL DEFAULT '',
    "exact_address" TEXT NOT NULL DEFAULT '',
    "arrival_reference" TEXT NOT NULL DEFAULT '',
    "maps_url" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "studio_config_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_tech_sheets_client_id_key" ON "client_tech_sheets"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "nail_lengths_code_key" ON "nail_lengths"("code");

-- CreateIndex
CREATE INDEX "appointments_status_start_at_idx" ON "appointments"("status", "start_at");

-- CreateIndex
CREATE INDEX "appointments_start_at_idx" ON "appointments"("start_at");

-- CreateIndex
CREATE INDEX "appointments_client_id_idx" ON "appointments"("client_id");

-- CreateIndex
CREATE INDEX "appointments_client_email_idx" ON "appointments"("client_email");

-- CreateIndex
CREATE INDEX "appointment_logs_appointment_id_created_at_idx" ON "appointment_logs"("appointment_id", "created_at");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_tech_sheets" ADD CONSTRAINT "client_tech_sheets_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "catalog_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_completed_by_user_id_fkey" FOREIGN KEY ("completed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_logs" ADD CONSTRAINT "appointment_logs_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────── Añadido a mano (Prisma no lo expresa en el schema) ─────────

-- Configuración del estudio: una sola fila (decisión a).
ALTER TABLE "studio_config" ADD CONSTRAINT "studio_config_singleton_chk" CHECK ("id" = 1);

-- Integridad de datos (respaldo en BD de las validaciones de la API).
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_time_range_chk" CHECK ("end_at" > "start_at");
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_amounts_chk" CHECK ("price_total" >= 0 AND "deposit_amount" >= 0 AND "duration_min" > 0);
ALTER TABLE "catalog_services" ADD CONSTRAINT "catalog_services_amounts_chk" CHECK ("base_price" >= 0 AND "removal_price" >= 0 AND "base_duration_min" >= 0 AND "removal_duration_min" >= 0);
ALTER TABLE "catalog_effects" ADD CONSTRAINT "catalog_effects_amounts_chk" CHECK ("price" >= 0 AND "duration_min" >= 0);
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_amounts_chk" CHECK ("quantity" >= 0 AND "cost" >= 0);
ALTER TABLE "studio_config" ADD CONSTRAINT "studio_config_deposit_chk" CHECK ("deposit_amount" > 0);

-- Seguridad Supabase: el esquema "public" se expone por la API REST de Supabase (PostgREST) con la
-- clave anon, que es pública. RLS activado SIN políticas = acceso denegado por esa vía.
-- La API (Prisma) se conecta como dueña de las tablas y no se ve afectada.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "password_reset_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_tech_sheets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "catalog_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "catalog_effects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "nail_lengths" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "appointment_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "studio_config" ENABLE ROW LEVEL SECURITY;
-- La tabla de historial de Prisma no existe en la "shadow database" de migrate dev: activar solo si existe.
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

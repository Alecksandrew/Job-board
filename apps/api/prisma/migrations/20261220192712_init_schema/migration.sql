-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'USER');

-- CreateEnum
CREATE TYPE "WorkModel" AS ENUM ('REMOTE', 'HYBRID', 'ONSITE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "Seniority" AS ENUM ('INTERN', 'JUNIOR', 'PLENO', 'SENIOR', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "UserJobStatus" AS ENUM ('VISTA', 'SALVA', 'APLICADA');

-- CreateEnum
CREATE TYPE "SourceHealthStatus" AS ENUM ('OPERATIONAL', 'DEGRADED', 'DOWN');

-- CreateEnum
CREATE TYPE "CycleType" AS ENUM ('FAST', 'BROAD');

-- CreateEnum
CREATE TYPE "PlatformFilterMode" AS ENUM ('ALL', 'INCLUDE_ONLY', 'EXCLUDE');

-- CreateEnum
CREATE TYPE "SourceRunStatus" AS ENUM ('SUCCESS', 'ERROR');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('TELEGRAM');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "telegram_chat_id" TEXT,
    "telegram_link_token" TEXT,
    "telegram_token_expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sources" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "health_status" "SourceHealthStatus" NOT NULL DEFAULT 'OPERATIONAL',
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "last_success_at" TIMESTAMPTZ(6),
    "last_job_found_at" TIMESTAMPTZ(6),
    "last_alerted_at" TIMESTAMPTZ(6),

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "dedup_signature" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "work_model" "WorkModel" NOT NULL DEFAULT 'UNKNOWN',
    "seniority" "Seniority" NOT NULL DEFAULT 'UNKNOWN',
    "location" TEXT,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(6),
    "discovered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "matched_at" TIMESTAMPTZ(6),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_job_statuses" (
    "user_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "status" "UserJobStatus" NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_job_statuses_pkey" PRIMARY KEY ("user_id","job_id")
);

-- CreateTable
CREATE TABLE "alert_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "include_keywords" TEXT[],
    "exclude_keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "platform_filter_mode" "PlatformFilterMode" NOT NULL DEFAULT 'ALL',
    "platform_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "work_models" "WorkModel"[] DEFAULT ARRAY[]::"WorkModel"[],
    "seniorities" "Seniority"[] DEFAULT ARRAY[]::"Seniority"[],
    "regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "alert_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sent_notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "dedup_signature" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'TELEGRAM',
    "matched_profiles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sent_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_run_logs" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "cycle_type" "CycleType" NOT NULL,
    "status" "SourceRunStatus" NOT NULL,
    "jobs_found" INTEGER NOT NULL DEFAULT 0,
    "jobs_inserted" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL,
    "error_stage" TEXT,
    "error_message" TEXT,
    "error_context" JSONB,
    "executed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_run_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_telegram_chat_id_key" ON "users"("telegram_chat_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_telegram_link_token_key" ON "users"("telegram_link_token");

-- CreateIndex
CREATE UNIQUE INDEX "sources_slug_key" ON "sources"("slug");

-- CreateIndex
CREATE INDEX "jobs_discovered_at_idx" ON "jobs"("discovered_at" DESC);

-- CreateIndex
CREATE INDEX "jobs_dedup_signature_discovered_at_idx" ON "jobs"("dedup_signature", "discovered_at");

-- CreateIndex
CREATE INDEX "jobs_matched_at_idx" ON "jobs"("matched_at");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_source_id_external_id_key" ON "jobs"("source_id", "external_id");

-- CreateIndex
CREATE INDEX "user_job_statuses_job_id_idx" ON "user_job_statuses"("job_id");

-- CreateIndex
CREATE INDEX "user_job_statuses_user_id_status_idx" ON "user_job_statuses"("user_id", "status");

-- CreateIndex
CREATE INDEX "alert_profiles_user_id_idx" ON "alert_profiles"("user_id");

-- CreateIndex
CREATE INDEX "sent_notifications_user_id_dedup_signature_sent_at_idx" ON "sent_notifications"("user_id", "dedup_signature", "sent_at");

-- CreateIndex
CREATE INDEX "sent_notifications_job_id_idx" ON "sent_notifications"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX "sent_notifications_user_id_job_id_channel_key" ON "sent_notifications"("user_id", "job_id", "channel");

-- CreateIndex
CREATE INDEX "source_run_logs_source_id_executed_at_idx" ON "source_run_logs"("source_id", "executed_at" DESC);

-- CreateIndex
CREATE INDEX "source_run_logs_executed_at_idx" ON "source_run_logs"("executed_at");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_job_statuses" ADD CONSTRAINT "user_job_statuses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_job_statuses" ADD CONSTRAINT "user_job_statuses_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_profiles" ADD CONSTRAINT "alert_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sent_notifications" ADD CONSTRAINT "sent_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sent_notifications" ADD CONSTRAINT "sent_notifications_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_run_logs" ADD CONSTRAINT "source_run_logs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AttendeeStatus" AS ENUM ('registered', 'cancelled', 'replaced');

-- CreateEnum
CREATE TYPE "CheckinChannel" AS ENUM ('qr', 'name', 'mobile');

-- CreateEnum
CREATE TYPE "CheckinResult" AS ENUM ('success', 'duplicate', 'not_found');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('scheduled', 'changed', 'cancelled');

-- CreateEnum
CREATE TYPE "SessionUpdateType" AS ENUM ('room_change', 'time_change', 'speaker_change', 'cancelled', 'notice');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('admin', 'staff');

-- CreateTable
CREATE TABLE "attendees" (
    "id" TEXT NOT NULL,
    "registration_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "status" "AttendeeStatus" NOT NULL DEFAULT 'registered',
    "ticket_qr_code" TEXT NOT NULL,
    "checkin_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendee_replacements" (
    "id" TEXT NOT NULL,
    "original_attendee_id" TEXT NOT NULL,
    "new_attendee_id" TEXT NOT NULL,
    "reason" TEXT,
    "replaced_by_staff_id" TEXT NOT NULL,
    "replaced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendee_replacements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkin_logs" (
    "id" TEXT NOT NULL,
    "attendee_id" TEXT,
    "channel" "CheckinChannel" NOT NULL,
    "result" "CheckinResult" NOT NULL,
    "counter_id" TEXT NOT NULL,
    "operator_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkin_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venues" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "occupied" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "speaker_name" TEXT NOT NULL,
    "venue_id" TEXT NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3) NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'scheduled',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_updates" (
    "id" SERIAL NOT NULL,
    "session_id" TEXT NOT NULL,
    "update_type" "SessionUpdateType" NOT NULL,
    "payload_json" JSONB NOT NULL,
    "created_by_staff_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'staff',
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendees_registration_code_key" ON "attendees"("registration_code");

-- CreateIndex
CREATE UNIQUE INDEX "attendees_ticket_qr_code_key" ON "attendees"("ticket_qr_code");

-- CreateIndex
CREATE INDEX "attendees_name_idx" ON "attendees"("name");

-- CreateIndex
CREATE INDEX "attendees_mobile_idx" ON "attendees"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "attendee_replacements_original_attendee_id_key" ON "attendee_replacements"("original_attendee_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendee_replacements_new_attendee_id_key" ON "attendee_replacements"("new_attendee_id");

-- CreateIndex
CREATE INDEX "checkin_logs_attendee_id_created_at_idx" ON "checkin_logs"("attendee_id", "created_at");

-- CreateIndex
CREATE INDEX "sessions_start_at_idx" ON "sessions"("start_at");

-- CreateIndex
CREATE INDEX "session_updates_id_created_at_idx" ON "session_updates"("id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_email_key" ON "staff_users"("email");

-- AddForeignKey
ALTER TABLE "attendee_replacements" ADD CONSTRAINT "attendee_replacements_original_attendee_id_fkey" FOREIGN KEY ("original_attendee_id") REFERENCES "attendees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendee_replacements" ADD CONSTRAINT "attendee_replacements_new_attendee_id_fkey" FOREIGN KEY ("new_attendee_id") REFERENCES "attendees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendee_replacements" ADD CONSTRAINT "attendee_replacements_replaced_by_staff_id_fkey" FOREIGN KEY ("replaced_by_staff_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkin_logs" ADD CONSTRAINT "checkin_logs_attendee_id_fkey" FOREIGN KEY ("attendee_id") REFERENCES "attendees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkin_logs" ADD CONSTRAINT "checkin_logs_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_updates" ADD CONSTRAINT "session_updates_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_updates" ADD CONSTRAINT "session_updates_created_by_staff_id_fkey" FOREIGN KEY ("created_by_staff_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


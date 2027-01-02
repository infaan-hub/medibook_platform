-- Performance indexes (hot query paths: geo doctor search, admin lists, appointment lookups).
-- Safe to run online: CREATE INDEX CONCURRENTLY is not usable inside Prisma migrations,
-- so we use IF NOT EXISTS with standard CREATE INDEX.

-- Doctor geo bounding-box prefilter (doctorListWhere latitude/longitude range).
CREATE INDEX IF NOT EXISTS "doctor_lat_lng_idx" ON "doctors_doctor" ("latitude", "longitude");

-- Admin user management filters.
CREATE INDEX IF NOT EXISTS "user_role_active_idx" ON "accounts_user" ("role", "is_active");

-- Patient/doctor appointment history (soft-delete aware).
CREATE INDEX IF NOT EXISTS "appt_patient_deleted_date_idx" ON "appointments_appointment" ("patient_id", "deleted_at", "appointment_date");
CREATE INDEX IF NOT EXISTS "appt_doctor_deleted_date_idx" ON "appointments_appointment" ("doctor_id", "deleted_at", "appointment_date");

-- Unread notification count / listing (recipient + read state + recency).
CREATE INDEX IF NOT EXISTS "notification_recipient_read_created_idx" ON "notifications_notification" ("recipient_id", "is_read", "created_at" DESC);

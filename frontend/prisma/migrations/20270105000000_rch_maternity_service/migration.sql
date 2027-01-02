-- Maternity service (delivery + newborn + postnatal) linked one-to-one to an RCH request.
CREATE TABLE IF NOT EXISTS "public"."rch_maternity" (
  "id" SERIAL NOT NULL,
  "request_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'admitted',
  "admitted_at" TIMESTAMP(3),
  "delivery_date" DATE,
  "delivery_time" VARCHAR(16),
  "delivery_place" TEXT,
  "delivery_mode" TEXT,
  "pregnancy_outcome" TEXT,
  "complications" TEXT,
  "blood_loss_ml" INTEGER,
  "provider_name" TEXT,
  "provider_role" TEXT,
  "mother_condition" TEXT,
  "discharge_date" DATE,
  "discharge_time" VARCHAR(16),
  "newborn_sex" TEXT,
  "birth_weight_kg" DOUBLE PRECISION,
  "apgar_score_1min" INTEGER,
  "apgar_score_5min" INTEGER,
  "newborn_condition" TEXT,
  "newborn_notes" TEXT,
  "pnc_visit_date" DATE,
  "pnc_mother_condition" TEXT,
  "pnc_baby_condition" TEXT,
  "family_planning_counseling" TEXT,
  "next_pnc_date" DATE,
  "notes" TEXT,
  "completed_by_name" TEXT,
  "completed_by_role" TEXT,
  "completed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rch_maternity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "rch_maternity_request_id_key" ON "public"."rch_maternity"("request_id");
CREATE INDEX IF NOT EXISTS "rch_maternity_status_idx" ON "public"."rch_maternity"("status");
CREATE INDEX IF NOT EXISTS "rch_maternity_delivery_date_idx" ON "public"."rch_maternity"("delivery_date");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rch_maternity_request_id_fkey') THEN
    ALTER TABLE "public"."rch_maternity"
      ADD CONSTRAINT "rch_maternity_request_id_fkey"
      FOREIGN KEY ("request_id") REFERENCES "public"."rch_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

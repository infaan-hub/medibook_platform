-- Patient insurance profiles, visit-level insurance snapshot, and claim tracking.

CREATE TABLE "patient_insurance_profile" (
    "id" SERIAL NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "provider" VARCHAR(120) NOT NULL,
    "scheme" VARCHAR(120) NOT NULL DEFAULT '',
    "member_no" VARCHAR(80) NOT NULL,
    "policy_no" VARCHAR(80) NOT NULL DEFAULT '',
    "relationship" VARCHAR(20) NOT NULL DEFAULT 'self',
    "employer" VARCHAR(150) NOT NULL DEFAULT '',
    "valid_from" DATE,
    "valid_to" DATE,
    "auth_no" VARCHAR(80) NOT NULL DEFAULT '',
    "card_front_id" INTEGER,
    "card_back_id" INTEGER,
    "auth_letter_id" INTEGER,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patient_insurance_profile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "patient_insurance_profile_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "patient_insurance_profile_card_front_id_fkey" FOREIGN KEY ("card_front_id") REFERENCES "media_file"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "patient_insurance_profile_card_back_id_fkey" FOREIGN KEY ("card_back_id") REFERENCES "media_file"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "patient_insurance_profile_auth_letter_id_fkey" FOREIGN KEY ("auth_letter_id") REFERENCES "media_file"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "patient_insurance_profile_patient_id_is_default_idx" ON "patient_insurance_profile"("patient_id", "is_default");
CREATE INDEX "patient_insurance_profile_patient_id_is_active_idx" ON "patient_insurance_profile"("patient_id", "is_active");

ALTER TABLE "visit_account"
    ADD COLUMN "payer_type" VARCHAR(20) NOT NULL DEFAULT 'cash',
    ADD COLUMN "insurance_profile_id" INTEGER,
    ADD COLUMN "insurance_provider" VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_scheme" VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_member_no" VARCHAR(80) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_policy_no" VARCHAR(80) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_relationship" VARCHAR(20) NOT NULL DEFAULT 'self',
    ADD COLUMN "insurance_employer" VARCHAR(150) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_valid_from" DATE,
    ADD COLUMN "insurance_valid_to" DATE,
    ADD COLUMN "insurance_auth_no" VARCHAR(80) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_media_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    ADD COLUMN "insurance_evidence" JSONB,
    ADD COLUMN "insurance_status" VARCHAR(20) NOT NULL DEFAULT 'not_required',
    ADD COLUMN "insurance_copay_percent" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "insurance_copay_amount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "insurance_covered_amount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "insurance_patient_due_amount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "insurance_notes" VARCHAR(500) NOT NULL DEFAULT '',
    ADD COLUMN "insurance_updated_by" INTEGER,
    ADD COLUMN "insurance_updated_at" TIMESTAMP(3);

ALTER TABLE "visit_account"
    ADD CONSTRAINT "visit_account_insurance_profile_id_fkey" FOREIGN KEY ("insurance_profile_id") REFERENCES "patient_insurance_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "visit_account_payer_type_insurance_status_idx" ON "visit_account"("payer_type", "insurance_status");
CREATE INDEX "visit_account_insurance_profile_id_idx" ON "visit_account"("insurance_profile_id");

CREATE TABLE "insurance_claim" (
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "claim_no" VARCHAR(80) NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "amount_claimed" INTEGER NOT NULL DEFAULT 0,
    "amount_approved" INTEGER NOT NULL DEFAULT 0,
    "reference" VARCHAR(120) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "evidence_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "evidence" JSONB,
    "submitted_at" TIMESTAMP(3),
    "submitted_by" INTEGER,
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "rejected_at" TIMESTAMP(3),
    "updated_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "insurance_claim_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "insurance_claim_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "visit_account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "insurance_claim_account_id_key" ON "insurance_claim"("account_id");
CREATE INDEX "insurance_claim_status_created_at_idx" ON "insurance_claim"("status", "created_at");

CREATE TABLE "insurance_claim_event" (
    "id" SERIAL NOT NULL,
    "claim_id" INTEGER,
    "account_id" INTEGER NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT '',
    "note" VARCHAR(500) NOT NULL DEFAULT '',
    "actor_id" INTEGER,
    "actor_role" VARCHAR(30) NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "insurance_claim_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "insurance_claim_event_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "insurance_claim"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "insurance_claim_event_claim_id_created_at_idx" ON "insurance_claim_event"("claim_id", "created_at");
CREATE INDEX "insurance_claim_event_account_id_created_at_idx" ON "insurance_claim_event"("account_id", "created_at");

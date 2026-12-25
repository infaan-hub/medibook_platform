-- clean up partial apply if any
DROP TABLE IF EXISTS "ipd_admission";

-- CreateTable
CREATE TABLE "ipd_admission" (
    "id" SERIAL NOT NULL,
    "admission_number" VARCHAR(40) NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "admission_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "admission_type" VARCHAR(20) NOT NULL DEFAULT 'walk_in',
    "referring_doctor_id" INTEGER,
    "bed" VARCHAR(60),
    "room" VARCHAR(60),
    "status" VARCHAR(20) NOT NULL DEFAULT 'admitted',
    "notes" TEXT,
    "admitted_by_id" INTEGER,
    "discharged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ipd_admission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ipd_admission_admission_number_key" ON "ipd_admission"("admission_number");
CREATE INDEX "ipd_admission_patient_id_status_idx" ON "ipd_admission"("patient_id", "status");
CREATE INDEX "ipd_admission_status_created_at_idx" ON "ipd_admission"("status", "created_at");
CREATE INDEX "ipd_admission_referring_doctor_id_idx" ON "ipd_admission"("referring_doctor_id");

ALTER TABLE "ipd_admission" ADD CONSTRAINT "ipd_admission_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_admission" ADD CONSTRAINT "ipd_admission_referring_doctor_id_fkey" FOREIGN KEY ("referring_doctor_id") REFERENCES "doctors_doctor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "labs_laborder" ADD COLUMN "sample_status" VARCHAR(30);
ALTER TABLE "labs_laborder" ADD COLUMN "sample_collected_at" TIMESTAMP(3);
ALTER TABLE "labs_laborder" ADD COLUMN "sample_collected_by" INTEGER;

-- CreateTable
CREATE TABLE "ipd_medication_admin" (
    "id" SERIAL NOT NULL,
    "admission_id" INTEGER NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "medication_name" VARCHAR(200) NOT NULL,
    "dose" VARCHAR(100),
    "route" VARCHAR(60),
    "frequency" VARCHAR(100),
    "scheduled_time" TIMESTAMP(3),
    "status" VARCHAR(20) NOT NULL DEFAULT 'due',
    "administered_by" INTEGER,
    "administered_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ipd_medication_admin_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ipd_medication_admin_admission_id_status_idx" ON "ipd_medication_admin"("admission_id", "status");
CREATE INDEX "ipd_medication_admin_patient_id_idx" ON "ipd_medication_admin"("patient_id");

CREATE TABLE "ipd_nurse_task" (
    "id" SERIAL NOT NULL,
    "admission_id" INTEGER,
    "patient_id" INTEGER,
    "title" VARCHAR(200) NOT NULL,
    "task_type" VARCHAR(40) NOT NULL DEFAULT 'general',
    "due_at" TIMESTAMP(3),
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "notes" TEXT,
    "created_by" INTEGER NOT NULL,
    "completed_by" INTEGER,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ipd_nurse_task_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ipd_nurse_task_admission_id_status_idx" ON "ipd_nurse_task"("admission_id", "status");
CREATE INDEX "ipd_nurse_task_status_due_at_idx" ON "ipd_nurse_task"("status", "due_at");

CREATE TABLE "ipd_assessment" (
    "id" SERIAL NOT NULL,
    "admission_id" INTEGER NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "author_id" INTEGER NOT NULL,
    "template_type" VARCHAR(60) NOT NULL DEFAULT 'admission',
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_assessment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ipd_assessment_admission_id_created_at_idx" ON "ipd_assessment"("admission_id", "created_at");

ALTER TABLE "ipd_medication_admin" ADD CONSTRAINT "ipd_medication_admin_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "ipd_admission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_medication_admin" ADD CONSTRAINT "ipd_medication_admin_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_nurse_task" ADD CONSTRAINT "ipd_nurse_task_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "ipd_admission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_nurse_task" ADD CONSTRAINT "ipd_nurse_task_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ipd_assessment" ADD CONSTRAINT "ipd_assessment_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "ipd_admission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_assessment" ADD CONSTRAINT "ipd_assessment_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

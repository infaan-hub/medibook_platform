-- Link inpatient appointments (IPD appointment / IPD emergency rows) to
-- their IPD admission so guards, cancellation rules and billing can route
-- the visit to the admission's visit account.

-- AlterTable
ALTER TABLE "appointments_appointment" ADD COLUMN "ipd_admission_id" INTEGER;

-- CreateIndex
CREATE INDEX "appointments_appointment_ipd_admission_id_idx" ON "appointments_appointment"("ipd_admission_id");

-- AddForeignKey
ALTER TABLE "appointments_appointment" ADD CONSTRAINT "appointments_appointment_ipd_admission_id_fkey" FOREIGN KEY ("ipd_admission_id") REFERENCES "ipd_admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

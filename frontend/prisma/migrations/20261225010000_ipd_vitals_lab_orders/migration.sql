-- AlterTable
ALTER TABLE "vitals_vital" ADD COLUMN "ipd_admission_id" INTEGER;
ALTER TABLE "labs_laborder" ADD COLUMN "ipd_admission_id" INTEGER;

-- CreateIndex
CREATE INDEX "vitals_vital_ipd_admission_id_idx" ON "vitals_vital"("ipd_admission_id");
CREATE INDEX "labs_laborder_ipd_admission_id_idx" ON "labs_laborder"("ipd_admission_id");

-- AddForeignKey
ALTER TABLE "vitals_vital" ADD CONSTRAINT "vitals_vital_ipd_admission_id_fkey" FOREIGN KEY ("ipd_admission_id") REFERENCES "ipd_admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "labs_laborder" ADD CONSTRAINT "labs_laborder_ipd_admission_id_fkey" FOREIGN KEY ("ipd_admission_id") REFERENCES "ipd_admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

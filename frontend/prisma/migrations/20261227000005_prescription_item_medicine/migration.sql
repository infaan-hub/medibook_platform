ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "medicine_id" INTEGER;
ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "usage" VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "dosage_mode" VARCHAR(20) NOT NULL DEFAULT '';
ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "quantity" INTEGER;
ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "dispensed_qty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "prescriptions_prescriptionitem" ADD COLUMN IF NOT EXISTS "dispensed_at" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "prescriptions_prescriptionitem_medicine_id_idx" ON "prescriptions_prescriptionitem"("medicine_id");

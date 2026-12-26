ALTER TABLE "medi_equipment_usage" ADD COLUMN IF NOT EXISTS "patient_id" INTEGER;
CREATE INDEX IF NOT EXISTS "medi_equipment_usage_patient_id_idx" ON "medi_equipment_usage"("patient_id");

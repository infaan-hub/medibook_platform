-- AlterTable
ALTER TABLE "medi_equipment_usage" ADD COLUMN "finalized_at" TIMESTAMP(3),
ADD COLUMN "finalized_by" INTEGER;

-- CreateIndex
CREATE INDEX "medi_equipment_usage_finalized_at_idx" ON "medi_equipment_usage"("finalized_at");

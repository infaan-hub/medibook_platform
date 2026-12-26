-- AlterTable
ALTER TABLE "pharmacy_medicine" ADD COLUMN "barcode" VARCHAR(12);
-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_medicine_barcode_key" ON "pharmacy_medicine"("barcode");

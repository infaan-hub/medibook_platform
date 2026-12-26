-- AlterTable
ALTER TABLE "pharmacy_medicine" ADD COLUMN "unit_of_measure" VARCHAR(40);
ALTER TABLE "pharmacy_medicine" ADD COLUMN "requires_prescription" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "pharmacy_medicine" ADD COLUMN "description" TEXT;
ALTER TABLE "pharmacy_medicine" ADD COLUMN "photo" VARCHAR(255);
ALTER TABLE "pharmacy_medicine" ADD COLUMN "total_packages" INTEGER;
ALTER TABLE "pharmacy_medicine" ADD COLUMN "package_size" INTEGER;
ALTER TABLE "pharmacy_medicine" ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "pharmacy_medicine" ADD COLUMN "category_id" INTEGER;

-- CreateTable
CREATE TABLE "med_category" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "med_category_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "med_category_name_key" ON "med_category"("name");

CREATE TABLE "stock_movement" (
    "id" SERIAL NOT NULL,
    "medicine_id" INTEGER NOT NULL,
    "type" VARCHAR(10) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" VARCHAR(40),
    "notes" TEXT,
    "actor_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "stock_movement_medicine_id_created_at_idx" ON "stock_movement"("medicine_id", "created_at");

CREATE TABLE "medicine_barcode" (
    "id" SERIAL NOT NULL,
    "barcode" VARCHAR(12) NOT NULL,
    "medicine_id" INTEGER NOT NULL,
    "batch_id" INTEGER,
    "sold" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "medicine_barcode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "medicine_barcode_barcode_key" ON "medicine_barcode"("barcode");
CREATE INDEX "medicine_barcode_medicine_id_idx" ON "medicine_barcode"("medicine_id");

-- AddForeignKey
ALTER TABLE "pharmacy_medicine" ADD CONSTRAINT "pharmacy_medicine_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "med_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "pharmacy_medicine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "medicine_barcode" ADD CONSTRAINT "medicine_barcode_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "pharmacy_medicine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "medicine_barcode" ADD CONSTRAINT "medicine_barcode_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "pharmacy_batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "pharmacy_medicine_unit_of_measure_idx" ON "pharmacy_medicine"("unit_of_measure");

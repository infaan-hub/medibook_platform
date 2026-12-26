-- CreateTable
CREATE TABLE "medi_equipment" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "unit" VARCHAR(40) NOT NULL DEFAULT 'piece',
    "price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medi_equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medi_equipment_usage" (
    "id" SERIAL NOT NULL,
    "equipment_id" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "used_by" INTEGER,
    "context" VARCHAR(60),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medi_equipment_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medi_equipment_usage_equipment_id_created_at_idx" ON "medi_equipment_usage"("equipment_id", "created_at");

-- AddForeignKey
ALTER TABLE "medi_equipment_usage" ADD CONSTRAINT "medi_equipment_usage_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "medi_equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "pharmacy_medicine" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "generic_name" VARCHAR(200),
    "category" VARCHAR(120),
    "form" VARCHAR(80),
    "strength" VARCHAR(80),
    "unit" VARCHAR(40),
    "manufacturer" VARCHAR(200),
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "selling_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pharmacy_medicine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pharmacy_medicine_name_idx" ON "pharmacy_medicine"("name");
CREATE INDEX "pharmacy_medicine_category_idx" ON "pharmacy_medicine"("category");

CREATE TABLE "pharmacy_batch" (
    "id" SERIAL NOT NULL,
    "medicine_id" INTEGER NOT NULL,
    "batch_number" VARCHAR(80) NOT NULL,
    "expiry_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "received_qty" INTEGER NOT NULL DEFAULT 0,
    "location" VARCHAR(120),
    "supplier" VARCHAR(200),
    "purchase_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pharmacy_batch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pharmacy_batch_medicine_id_idx" ON "pharmacy_batch"("medicine_id");
CREATE INDEX "pharmacy_batch_expiry_date_idx" ON "pharmacy_batch"("expiry_date");

CREATE TABLE "pharmacy_dispense" (
    "id" SERIAL NOT NULL,
    "type" VARCHAR(10) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'dispensed',
    "patient_id" INTEGER,
    "admission_id" INTEGER,
    "appointment_id" INTEGER,
    "prescription_id" INTEGER,
    "dispensed_by" INTEGER NOT NULL,
    "dispensed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_dispense_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pharmacy_dispense_patient_id_idx" ON "pharmacy_dispense"("patient_id");
CREATE INDEX "pharmacy_dispense_admission_id_idx" ON "pharmacy_dispense"("admission_id");
CREATE INDEX "pharmacy_dispense_type_dispensed_at_idx" ON "pharmacy_dispense"("type", "dispensed_at");

CREATE TABLE "pharmacy_dispense_item" (
    "id" SERIAL NOT NULL,
    "dispense_id" INTEGER NOT NULL,
    "medicine_id" INTEGER NOT NULL,
    "batch_id" INTEGER,
    "quantity" INTEGER NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "pharmacy_dispense_item_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pharmacy_dispense_item_dispense_id_idx" ON "pharmacy_dispense_item"("dispense_id");
CREATE INDEX "pharmacy_dispense_item_medicine_id_idx" ON "pharmacy_dispense_item"("medicine_id");

CREATE TABLE "pharmacy_bill" (
    "id" SERIAL NOT NULL,
    "dispense_id" INTEGER NOT NULL,
    "patient_id" INTEGER,
    "total_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'unpaid',
    "payment_method" VARCHAR(40),
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pharmacy_bill_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pharmacy_bill_dispense_id_key" ON "pharmacy_bill"("dispense_id");
CREATE INDEX "pharmacy_bill_patient_id_idx" ON "pharmacy_bill"("patient_id");
CREATE INDEX "pharmacy_bill_status_idx" ON "pharmacy_bill"("status");

CREATE TABLE "pharmacy_audit_log" (
    "id" SERIAL NOT NULL,
    "actor_id" INTEGER,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" INTEGER,
    "details" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_audit_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pharmacy_audit_log_entity_type_entity_id_idx" ON "pharmacy_audit_log"("entity_type", "entity_id");
CREATE INDEX "pharmacy_audit_log_created_at_idx" ON "pharmacy_audit_log"("created_at");

ALTER TABLE "pharmacy_batch" ADD CONSTRAINT "pharmacy_batch_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "pharmacy_medicine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pharmacy_dispense" ADD CONSTRAINT "pharmacy_dispense_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pharmacy_dispense_item" ADD CONSTRAINT "pharmacy_dispense_item_dispense_id_fkey" FOREIGN KEY ("dispense_id") REFERENCES "pharmacy_dispense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pharmacy_dispense_item" ADD CONSTRAINT "pharmacy_dispense_item_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "pharmacy_medicine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_bill" ADD CONSTRAINT "pharmacy_bill_dispense_id_fkey" FOREIGN KEY ("dispense_id") REFERENCES "pharmacy_dispense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

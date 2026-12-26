-- AlterTable
ALTER TABLE "medi_equipment" ADD COLUMN IF NOT EXISTS "kind" VARCHAR(20) NOT NULL DEFAULT 'vital';
ALTER TABLE "medi_equipment" ADD COLUMN IF NOT EXISTS "test_name" VARCHAR(120);

-- AlterTable
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_request_status" VARCHAR(20);
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_requested_at" TIMESTAMP(3);
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_requested_by" INTEGER;
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_decided_at" TIMESTAMP(3);
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_decided_by" INTEGER;
ALTER TABLE "ipd_admission" ADD COLUMN "discharge_decision_note" TEXT;

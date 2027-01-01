ALTER TABLE "visit_charge"
ADD COLUMN "adjustment_amount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "adjustment_reason" VARCHAR(500) NOT NULL DEFAULT '',
ADD COLUMN "adjusted_by" INTEGER,
ADD COLUMN "adjusted_at" TIMESTAMP(3);

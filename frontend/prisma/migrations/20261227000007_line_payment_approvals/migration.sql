ALTER TABLE "pharmacy_dispense_item" ADD COLUMN "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "medi_equipment_usage" ADD COLUMN "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "bill_id" INTEGER;
ALTER TABLE "medi_equipment_usage" ADD CONSTRAINT "medi_equipment_usage_bill_id_fkey"
  FOREIGN KEY ("bill_id") REFERENCES "pharmacy_bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "medi_equipment_usage_bill_id_idx" ON "medi_equipment_usage"("bill_id");

-- Allocate existing medicine payments in item order. Historical equipment usages
-- have no bill reference and cannot be safely matched automatically.
WITH lines AS (
  SELECT i.id, i.total_price,
    CASE WHEN b.status = 'paid' THEN b.total_amount ELSE b.paid_amount END AS paid,
    COALESCE(SUM(i.total_price) OVER (PARTITION BY i.dispense_id ORDER BY i.id
      ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS preceding
  FROM pharmacy_dispense_item i JOIN pharmacy_bill b ON b.dispense_id = i.dispense_id
)
UPDATE pharmacy_dispense_item i SET paid_amount = GREATEST(0, LEAST(lines.total_price, lines.paid - lines.preceding))
FROM lines WHERE i.id = lines.id;

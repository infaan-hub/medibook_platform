ALTER TABLE visit_account ADD COLUMN reconciled_at TIMESTAMP(3), ADD COLUMN reconciled_by INTEGER;
CREATE TABLE visit_payment_allocation (
  payment_id INTEGER NOT NULL REFERENCES visit_payment(id) ON DELETE RESTRICT,
  charge_id INTEGER NOT NULL REFERENCES visit_charge(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount > 0),
  recorded_by INTEGER,
  note VARCHAR(200),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (payment_id, charge_id)
);
CREATE INDEX visit_payment_allocation_charge_id_idx ON visit_payment_allocation(charge_id);

-- Only import allocations whose original reference identifies the charge.
-- Cap cumulative allocations at the charge value. Leave the remainder for review.
WITH candidates AS (
  SELECT p.id AS payment_id, c.id AS charge_id, p.amount,
    c.quantity::bigint * c.unit_price AS capacity,
    COALESCE(SUM(p.amount) OVER (PARTITION BY c.id ORDER BY p.id
      ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS preceding
  FROM visit_payment p JOIN visit_charge c ON c.account_id = p.account_id
    AND (p.request_key ~ ('^charge_' || c.id || '_')
      OR p.request_key = 'legacy:pharmacy:' || substring(c.source_key from '^pharmacy_bill:([0-9]+)$'))
  WHERE c.unit_price IS NOT NULL
)
INSERT INTO visit_payment_allocation(payment_id, charge_id, amount)
SELECT payment_id, charge_id, LEAST(amount::bigint, capacity - preceding)::integer
FROM candidates WHERE capacity > preceding AND amount > 0;

UPDATE visit_account a SET review_required = true
WHERE a.status = 'open' AND EXISTS (
  SELECT 1 FROM visit_payment p WHERE p.account_id = a.id
  AND p.amount > COALESCE((SELECT SUM(x.amount) FROM visit_payment_allocation x WHERE x.payment_id = p.id), 0)
);

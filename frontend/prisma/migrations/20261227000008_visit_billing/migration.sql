CREATE TABLE visit_account (
  id SERIAL PRIMARY KEY,
  patient_id INTEGER NOT NULL,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('OPD','WALK_IN','IPD')),
  appointment_id INTEGER UNIQUE,
  admission_id INTEGER UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  review_required BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at TIMESTAMP(3),
  CHECK ((kind = 'IPD' AND admission_id IS NOT NULL AND appointment_id IS NULL)
    OR (kind IN ('OPD','WALK_IN') AND appointment_id IS NOT NULL AND admission_id IS NULL))
);
CREATE INDEX visit_account_patient_id_created_at_idx ON visit_account(patient_id, created_at);
CREATE TABLE visit_tariff (
  code VARCHAR(80) PRIMARY KEY, label VARCHAR(200) NOT NULL,
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0), active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE visit_charge (
  id SERIAL PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES visit_account(id) ON DELETE RESTRICT,
  source_key VARCHAR(120) NOT NULL UNIQUE, category VARCHAR(30) NOT NULL,
  label VARCHAR(200) NOT NULL, quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price INTEGER CHECK (unit_price >= 0), created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX visit_charge_account_id_idx ON visit_charge(account_id);
CREATE TABLE visit_payment (
  id SERIAL PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES visit_account(id) ON DELETE RESTRICT,
  request_key VARCHAR(100) NOT NULL UNIQUE, amount INTEGER NOT NULL CHECK (amount > 0),
  method VARCHAR(30) NOT NULL, received_by INTEGER NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX visit_payment_account_id_idx ON visit_payment(account_id);

-- Bring active encounters forward for explicit reconciliation. Only records
-- with an actual encounter reference are imported.
INSERT INTO visit_account (patient_id, kind, appointment_id, review_required)
SELECT patient_id, CASE WHEN appointment_type::text = 'WALK_IN' THEN 'WALK_IN' ELSE 'OPD' END, id, true
FROM appointments_appointment
WHERE checked_in_at IS NOT NULL AND status::text IN ('accepted','in_progress') AND deleted_at IS NULL;
INSERT INTO visit_account (patient_id, kind, admission_id, review_required)
SELECT patient_id, 'IPD', id, true FROM ipd_admission WHERE status = 'admitted';
INSERT INTO visit_charge (account_id, source_key, category, label, quantity)
SELECT id, 'consultation:' || appointment_id, 'consultation', 'Consultation', 1
FROM visit_account WHERE appointment_id IS NOT NULL;
INSERT INTO visit_charge (account_id, source_key, category, label, quantity)
SELECT a.id, 'lab_order:' || l.id, 'lab', LEFT(l.test_name,200), 1
FROM labs_laborder l JOIN visit_account a
  ON (a.admission_id = l.ipd_admission_id OR (l.ipd_admission_id IS NULL AND a.appointment_id = l.appointment_id))
WHERE l.status::text <> 'cancelled' AND a.patient_id = l.patient_id;
INSERT INTO visit_charge (account_id, source_key, category, label, quantity, unit_price)
SELECT a.id, 'pharmacy_bill:' || b.id,
  CASE WHEN EXISTS (SELECT 1 FROM pharmacy_dispense_item i WHERE i.dispense_id = d.id) THEN 'medicine' ELSE 'procedure' END,
  'Imported pharmacy bill #' || b.id, 1, ROUND(b.total_amount)::integer
FROM pharmacy_bill b JOIN pharmacy_dispense d ON d.id = b.dispense_id
JOIN visit_account a ON (a.admission_id = d.admission_id OR (d.admission_id IS NULL AND a.appointment_id = d.appointment_id))
WHERE a.patient_id = d.patient_id;
INSERT INTO visit_payment (account_id, request_key, amount, method, received_by)
SELECT c.account_id, 'legacy:pharmacy:' || b.id,
  ROUND(CASE WHEN b.status = 'paid' THEN b.total_amount ELSE b.paid_amount END)::integer, 'legacy', 0
FROM visit_charge c JOIN pharmacy_bill b ON c.source_key = 'pharmacy_bill:' || b.id
WHERE ROUND(CASE WHEN b.status = 'paid' THEN b.total_amount ELSE b.paid_amount END) > 0;

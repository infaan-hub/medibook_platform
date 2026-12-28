-- Perf indexes for hot billing/dashboard filters.
CREATE INDEX IF NOT EXISTS "visit_account_status_created_idx" ON "visit_account" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "visit_account_kind_status_idx" ON "visit_account" ("kind", "status");
CREATE INDEX IF NOT EXISTS "pharmacy_dispense_status_created_idx" ON "pharmacy_dispense" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "lab_order_status_created_idx" ON "labs_laborder" ("status", "created_at");

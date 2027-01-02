-- Corrective fix: rch_request was found with RLS enabled/forced but no policies,
-- which blocks all reads/writes (causing 500 on /api/rch register).
-- Disable RLS on RCH tables to match the actual DB state and restore access.
-- (Re-enable with proper policies when the app_* RLS helper functions/policies
-- are deployed consistently across environments.)

ALTER TABLE IF EXISTS public.rch_request DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rch_request NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rch_record DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rch_record NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rch_visit DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rch_visit NO FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rch_request_access ON public.rch_request;
DROP POLICY IF EXISTS rch_record_access ON public.rch_record;
DROP POLICY IF EXISTS rch_visit_access ON public.rch_visit;

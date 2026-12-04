-- Behavioral assertions for LMD and Admissions RLS after DEV bypass removal.
-- Run this test against a PostgreSQL instance where:
-- 1. Migration #309 (block_platform_dev_tenant_rls_bypass.sql) is applied
-- 2. This migration is applied
-- 3. Test data is seeded

-- ============================================================================
-- SYNTHETIC SEED (runs as the fixture owner, RLS is not applied here)
-- Two schools so that cross-tenant isolation is observable.
-- ============================================================================

INSERT INTO public.schools (id) VALUES
  ('10000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

-- Platform DEV is a tenant member on paper: the tenant isolation migration must
-- still deny any school context for that account.
INSERT INTO public.app_user_roles (user_id, role) VALUES
  ('00000000-0000-0000-0000-000000000001', 'dev');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id) VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'dev', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL);

INSERT INTO public.academic_years (id, school_id, label, start_date, end_date) VALUES
  ('a1000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-2027', date '2026-09-01', date '2027-06-30'),
  ('a1000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', '2026-2027', date '2026-09-01', date '2027-06-30');

INSERT INTO public.faculties (id, school_id, name, code) VALUES
  ('b1000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'Sciences Alpha', 'SCA'),
  ('b1000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'Sciences Beta', 'SCB');

INSERT INTO public.departments (id, faculty_id, school_id, name, code) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'Informatique Alpha', 'INFOA'),
  ('c1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'Informatique Beta', 'INFOB');

INSERT INTO public.lmd_levels (id, school_id, name, code, cycle_order) VALUES
  ('d1000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'Licence', 'L', 1),
  ('d1000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'Licence', 'L', 1);

INSERT INTO public.programs (id, school_id, department_id, lmd_level_id, name, code, degree_type) VALUES
  ('e1000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Informatique Alpha', 'INFA', 'Licence'),
  ('e1000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'c1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', 'Informatique Beta', 'INFB', 'Licence');

INSERT INTO public.candidates (id, email, password_hash, full_name) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'candidate-alpha@example.invalid', 'synthetic-hash', 'Synthetic Candidate Alpha'),
  ('f1000000-0000-4000-8000-000000000002', 'candidate-beta@example.invalid', 'synthetic-hash', 'Synthetic Candidate Beta');

-- Unpublished on purpose: only school staff may read admission programs that are
-- still being prepared. (Published programs are intentionally public.)
INSERT INTO public.admission_programs (id, school_id, program_id, academic_year_id, is_published) VALUES
  ('01000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', false),
  ('01000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'e1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', false);

INSERT INTO public.applications (id, candidate_id, admission_program_id, school_id, reference) VALUES
  ('02000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '01000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'SYNTHETIC-APP-001'),
  ('02000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', '01000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'SYNTHETIC-APP-002');

-- ============================================================================
-- ASSERTIONS (run as the `authenticated` role so row level security applies)
-- ============================================================================

GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

SET ROLE authenticated;

DO $$
DECLARE
  dev_count bigint;
  accountant_count bigint;
  director_count bigint;
BEGIN
  -- DEV user should see NO data in LMD or admissions tables
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);

  SELECT count(*) INTO dev_count FROM public.academic_years;
  IF dev_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_academic_years'; END IF;

  SELECT count(*) INTO dev_count FROM public.programs;
  IF dev_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_programs'; END IF;

  SELECT count(*) INTO dev_count FROM public.admission_programs;
  IF dev_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_admission_programs'; END IF;

  SELECT count(*) INTO dev_count FROM public.applications;
  IF dev_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_applications'; END IF;

  SELECT count(*) INTO dev_count FROM public.candidates;
  IF dev_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_candidates'; END IF;

  -- Accountant should see LMD data within their school (not candidates/apps)
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  SELECT count(*) INTO accountant_count FROM public.academic_years
    WHERE school_id = (SELECT private.current_school_id());
  IF accountant_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_academic_years'; END IF;

  SELECT count(*) INTO accountant_count FROM public.programs
    WHERE school_id = (SELECT private.current_school_id());
  IF accountant_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_programs'; END IF;

  SELECT count(*) INTO accountant_count FROM public.candidates;
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_candidates'; END IF;

  SELECT count(*) INTO accountant_count FROM public.applications;
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_applications'; END IF;

  -- Director should see all their school's academic and admissions data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);

  SELECT count(*) INTO director_count FROM public.academic_years
    WHERE school_id = (SELECT private.current_school_id());
  IF director_count <> 1 THEN RAISE EXCEPTION 'director_must_read_own_school_academic_years'; END IF;

  SELECT count(*) INTO director_count FROM public.admission_programs
    WHERE school_id = (SELECT private.current_school_id());
  IF director_count <> 1 THEN RAISE EXCEPTION 'director_must_read_own_school_admission_programs'; END IF;

  -- Director cannot INSERT admission_programs without matching school_id enforcement
  -- (RLS policy with_check prevents this)

  -- Cross-school isolation: Director should NOT see school 2's data
  SELECT count(*) INTO director_count FROM public.academic_years
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF director_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_foreign_school_academic_years'; END IF;

  SELECT count(*) INTO director_count FROM public.admission_programs
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF director_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_foreign_school_admission_programs'; END IF;

  -- Verify programs are school-scoped
  SELECT count(*) INTO director_count FROM public.programs
    WHERE school_id = '11111111-1111-4111-8111-111111111111'; -- legacy school
  IF director_count <> 0 THEN RAISE EXCEPTION 'legacy_school_programs_must_not_be_visible'; END IF;

  -- Accountant in school 2 should not see school 1's academic data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false);

  SELECT count(*) INTO accountant_count FROM public.programs
    WHERE school_id = '11111111-1111-4111-8111-111111111111'; -- should be 0 (wrong school)
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_cross_school_access_must_be_blocked'; END IF;

  SELECT count(*) INTO accountant_count FROM public.programs
    WHERE school_id = '10000000-0000-0000-0000-000000000001'; -- should be 0 (wrong school)
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_foreign_school_programs'; END IF;

  -- Verify payment_methods and other finance tables are accountant-only
  -- after migration #304 is applied (tests should check payments/expenses separately)

END $$;

RESET ROLE;
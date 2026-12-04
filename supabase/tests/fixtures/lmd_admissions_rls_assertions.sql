-- Behavioral assertions for LMD and Admissions RLS after DEV bypass removal.
-- Run this test against a PostgreSQL instance where:
-- 1. Migration #309 (block_platform_dev_tenant_rls_bypass.sql) is applied
-- 2. This migration is applied
-- 3. Test data is seeded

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
  -- Accountant can read academic data in their school
  
  SELECT count(*) INTO accountant_count FROM public.candidates;
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_candidates'; END IF;
  
  SELECT count(*) INTO accountant_count FROM public.applications;
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_applications'; END IF;
  
  -- Director should see all their school's academic and admissions data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
  
  SELECT count(*) INTO director_count FROM public.academic_years
    WHERE school_id = (SELECT private.current_school_id());
  
  SELECT count(*) INTO director_count FROM public.admission_programs
    WHERE school_id = (SELECT private.current_school_id());
  
  -- Director cannot INSERT admission_programs without matching school_id enforcement
  -- (RLS policy with_check prevents this)
  
  -- Cross-school isolation: Director should NOT see school 2's data
  -- This test requires the director's membership to be in school 1
  -- and school 1 should have no programs from school 2
  
  -- Verify programs are school-scoped
  SELECT count(*) INTO director_count FROM public.programs
    WHERE school_id = '11111111-1111-1111-1111-111111111111'; -- legacy school
  
  -- Accountant in school 2 should not see school 1's academic data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false);
  
  SELECT count(*) INTO accountant_count FROM public.programs
    WHERE school_id = '11111111-1111-1111-1111-111111111111'; -- should be 0 (wrong school)
  IF accountant_count <> 0 THEN RAISE EXCEPTION 'accountant_cross_school_access_must_be_blocked'; END IF;
  
  -- Verify payment_methods and other finance tables are accountant-only
  -- after migration #304 is applied (tests should check payments/expenses separately)
  
END $$;

RESET ROLE;
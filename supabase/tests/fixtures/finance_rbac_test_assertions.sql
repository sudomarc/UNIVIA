-- Behavioral assertions for finance RBAC (payment_methods, installments, student_credits, scholarships, overdue_alerts).
-- Run against PostgreSQL 17 after applying the migrations and the finance RBAC test setup.
--
-- The behavioral checks run under the `authenticated` role: the superuser that
-- applies the migrations bypasses RLS, so checks must be executed as a
-- non-privileged role with `request.jwt.claim.sub` impersonating each user.
-- Seeding of migration-created tables happens here, as the session owner,
-- before the role switch.

-- Seed payment methods per school (migration-created table).
INSERT INTO public.payment_methods (school_id, code, name, type, is_active, config) VALUES
  ('10000000-0000-0000-0000-000000000001', 'CASH', 'Espèces', 'cash', true, '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000001', 'MOMO', 'Mobile Money', 'mobile_money', true, '{"provider": "orange"}'),
  ('10000000-0000-0000-0000-000000000002', 'CHECK', 'Chèque', 'check', true, '{}'::jsonb)
ON CONFLICT DO NOTHING;

-- Explicit grants so the behavioral checks below are privilege-limited.
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fee_schedules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.student_credits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scholarships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.overdue_alerts TO authenticated;

SET ROLE authenticated;

DO $$
DECLARE
  readable_count bigint;
  insert_rejected boolean;
BEGIN
  -- DEV user should see NO data in ANY finance table
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.fee_schedules;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_installments'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_student_credits'; END IF;

  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_scholarships'; END IF;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_overdue_alerts'; END IF;

  -- Director in School Alpha should see payment_methods (READ) but not be able to CREATE cross-school
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 2 THEN RAISE EXCEPTION 'director_must_see_own_school_payment_methods'; END IF;

  -- Director should NOT see School Beta's data
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_foreign_school_payment_methods'; END IF;

  -- DEC-013: detailed student finance records are accountant-only
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_student_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_expenses'; END IF;

  -- Accountant in School Alpha should see READ-ONLY data (via finance_read)
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 2 THEN RAISE EXCEPTION 'accountant_must_see_own_school_payment_methods'; END IF;

  -- Accountant is the only role allowed on detailed payments/expenses (own tenant only)
  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_expenses'; END IF;

  -- Accountant should NOT be able to create payment_methods (only director/admin)
  BEGIN
    INSERT INTO public.payment_methods (school_id, code, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'CARD-NEW', 'New Method', 'card', true, '{}'::jsonb);
    RAISE EXCEPTION 'accountant_must_not_insert_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    -- This is expected
  END;

  -- Accountant should NOT write payment methods in a foreign school either
  BEGIN
    INSERT INTO public.payment_methods (school_id, code, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000002', 'FOREIGN', 'Foreign Method', 'card', true, '{}'::jsonb);
    RAISE EXCEPTION 'accountant_must_not_insert_foreign_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    -- This is expected
  END;

  -- Accountant should NOT see cross-school data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_see_foreign_school_payment_methods'; END IF;

  -- Accountant in School Beta should NOT see School Alpha's data
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000008',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'accountant_cross_school_access_must_be_blocked'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'beta_accountant_must_see_own_school_payments'; END IF;

  -- Registrar should NOT manage payment methods (configuration is director/admin only)
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  BEGIN
    INSERT INTO public.payment_methods (school_id, code, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'REG', 'Registrar Method', 'cash', true, '{}'::jsonb);
    RAISE EXCEPTION 'registrar_must_not_insert_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    -- This is expected
  END;

  -- Registrar has NO access to the finance tables under this policy set
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.fee_schedules;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_fee_schedules'; END IF;

  -- Teacher should have NO access to finance tables
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.fee_schedules;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_installments'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payments'; END IF;

  -- Verify policies exist on all tables
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='payment_methods' AND 'authenticated'=ANY(roles) AND cmd='SELECT') <> 1 THEN
    RAISE EXCEPTION 'payment_methods_must_have_one_select_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='fee_schedules' AND 'authenticated'=ANY(roles) AND cmd='SELECT') <> 1 THEN
    RAISE EXCEPTION 'fee_schedules_must_have_one_select_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='student_credits' AND 'authenticated'=ANY(roles) AND cmd='SELECT') <> 1 THEN
    RAISE EXCEPTION 'student_credits_must_have_one_select_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='scholarships' AND 'authenticated'=ANY(roles) AND cmd='SELECT') <> 1 THEN
    RAISE EXCEPTION 'scholarships_must_have_one_select_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='overdue_alerts' AND 'authenticated'=ANY(roles) AND cmd='SELECT') <> 1 THEN
    RAISE EXCEPTION 'overdue_alerts_must_have_one_select_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='payments' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'payments_must_have_one_non_overlapping_read_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='expenses' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'expenses_must_have_one_non_overlapping_read_policy';
  END IF;
END $$;

-- Director/admin manage payment methods: the write probe runs last because a
-- successful INSERT changes the visible row counts for School Alpha.
SET ROLE authenticated;
DO $$
DECLARE
  insert_allowed boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
  BEGIN
    INSERT INTO public.payment_methods (school_id, code, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'WIRE', 'Virement bancaire', 'bank_transfer', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'director_must_be_able_to_insert_own_school_payment_methods'; END IF;
END $$;

RESET ROLE;
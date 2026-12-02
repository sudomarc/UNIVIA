DO $$
BEGIN
  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'payments'
      AND 'authenticated' = ANY(roles)
      AND cmd IN ('SELECT', 'ALL')
  ) <> 1 THEN
    RAISE EXCEPTION 'payments_must_have_one_non_overlapping_read_policy';
  END IF;

  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'expenses'
      AND 'authenticated' = ANY(roles)
      AND cmd IN ('SELECT', 'ALL')
  ) <> 1 THEN
    RAISE EXCEPTION 'expenses_must_have_one_non_overlapping_read_policy';
  END IF;
END;
$$;

-- Behavioral tests for accountant-only student finance RLS.
-- Run after the DEV bypass and finance policies migrations on the CI fixture.
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_teacher_id() TO authenticated;

SET ROLE authenticated;
DO $$
DECLARE
  visible_count bigint;
BEGIN
  -- Platform DEV must not bypass RLS even with a synthetic school membership.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_can_read_student_payments'; END IF;

  -- Direction and administration may use aggregate finance_read, not individual ledgers.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'director_can_read_student_payments'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'admin_can_read_student_payments'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000006', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'registrar_can_read_student_payments'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000007', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'teacher_can_read_student_payments'; END IF;

  -- Accountant sees only the ledger of the accountant's own school.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_only_own_school_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_only_own_school_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000005', false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'second_accountant_must_read_only_second_school'; END IF;

  -- Non-accountants cannot create an individual payment ledger entry.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  BEGIN
    INSERT INTO public.payments (school_id, student_id, montant_gnf)
    VALUES ('10000000-0000-0000-0000-000000000001',
            '30000000-0000-0000-0000-000000000003', 1000);
    RAISE EXCEPTION 'director_unexpectedly_inserted_payment';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Accountant can create a payment only in the accountant's own school.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', false);
  INSERT INTO public.payments (school_id, student_id, montant_gnf)
  VALUES ('10000000-0000-0000-0000-000000000001',
          '30000000-0000-0000-0000-000000000003', 1000);

  BEGIN
    INSERT INTO public.payments (school_id, student_id, montant_gnf)
    VALUES ('10000000-0000-0000-0000-000000000002',
            '30000000-0000-0000-0000-000000000004', 1000);
    RAISE EXCEPTION 'accountant_unexpectedly_inserted_cross_tenant_payment';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;
RESET ROLE;

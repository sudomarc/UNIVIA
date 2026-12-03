-- Behavioral and catalog assertions for accountant-only finance RLS.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='payments'
      AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'payments_must_have_one_non_overlapping_read_policy';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='expenses'
      AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'expenses_must_have_one_non_overlapping_read_policy';
  END IF;
END $$;

GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_teacher_id() TO authenticated;

SET ROLE authenticated;
DO $$
DECLARE
  visible_count bigint;
  insert_rejected boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_can_read_student_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_can_read_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'director_can_read_student_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'director_can_read_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'admin_can_read_student_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'admin_can_read_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'registrar_can_read_student_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'registrar_can_read_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'teacher_can_read_student_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'teacher_can_read_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_only_own_tenant_payments'; END IF;
  SELECT count(*) INTO visible_count FROM public.expenses;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_only_own_tenant_expenses'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false);
  SELECT count(*) INTO visible_count FROM public.payments;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'accountant_must_not_read_foreign_tenant_payments'; END IF;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
  INSERT INTO public.payments (school_id,student_id,amount)
  VALUES ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003',300000);
  insert_rejected := false;
  BEGIN
    INSERT INTO public.payments (school_id,student_id,amount)
    VALUES ('10000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000004',400000);
  EXCEPTION WHEN insufficient_privilege THEN
    insert_rejected := true;
  END;
  IF NOT insert_rejected THEN RAISE EXCEPTION 'accountant_must_not_write_foreign_tenant_payments'; END IF;
END $$;
RESET ROLE;

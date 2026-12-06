-- Behavioral assertions for finance RBAC (payment_methods, installments, student_credits, scholarships, overdue_alerts).
-- Run against PostgreSQL 17 after applying the migrations and the finance RBAC test setup.
--
-- The behavioral checks run under the `authenticated` role: the superuser that
-- applies the migrations bypasses RLS, so checks must be executed as a
-- non-privileged role with `request.jwt.claim.sub` impersonating each user.
-- Seeding of migration-created tables happens here, as the session owner,
-- before the role switch.

-- Seed payment methods per school (migration-created table).
INSERT INTO public.payment_methods (school_id, name, type, is_active, config) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Espèces', 'cash', true, '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000001', 'Mobile Money', 'mobile_money', true, '{"provider": "orange"}'),
  ('10000000-0000-0000-0000-000000000002', 'Chèque', 'check', true, '{}'::jsonb)
ON CONFLICT DO NOTHING;

-- Seed installments
INSERT INTO public.installments (school_id, fee_id, installment_number, total_installments, amount_gnf, due_date, status) VALUES
  ('10000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   1, 3, 200000, '2026-12-01', 'pending')
ON CONFLICT DO NOTHING;

-- Seed student credits
INSERT INTO public.student_credits (id, student_id, school_id, original_payment_id, amount_gnf, remaining_balance_gnf) VALUES
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 50000, 50000),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002',
   '10000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002', 50000, 50000)
ON CONFLICT (id) DO NOTHING;

-- Seed scholarships
INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by) VALUES
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'partial', 50.00, 'active',
   '00000000-0000-0000-0000-000000000009')
ON CONFLICT DO NOTHING;

-- Seed overdue alerts
INSERT INTO public.overdue_alerts (payment_id, student_id, school_id, fee_id, days_overdue, amount_overdue_gnf, status) VALUES
  ((SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   10, 50000, 'sent')
ON CONFLICT DO NOTHING;

-- Explicit grants so the behavioral checks below are privilege-limited.
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.installments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.student_credits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_credit_usages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scholarships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.overdue_alerts TO authenticated;

SET ROLE authenticated;

DO $$
DECLARE
  readable_count bigint;
  insert_allowed boolean;
BEGIN
  -- DEV user should see NO data in ANY finance table
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_installments'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_student_credits'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_student_credit_usages'; END IF;

  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_scholarships'; END IF;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_overdue_alerts'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'dev_must_not_see_expenses'; END IF;

  -- Director in School Alpha: can MANAGE payment_methods, scholarships (write)
  -- but CANNOT read individual financial records (payment_methods read = accountant only)
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000009',false);

  -- Director can INSERT payment_methods (manage)
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Director Method', 'bank_transfer', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'director_must_be_able_to_insert_own_school_payment_methods'; END IF;

  -- Payment methods are school-level configuration, not individual student finance.
  -- The director's FOR ALL policy therefore includes SELECT for this tenant.
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 3 THEN RAISE EXCEPTION 'director_must_read_own_school_payment_methods'; END IF;

  -- Director CANNOT read installments (accountant only)
  SELECT count(*) INTO readable_count FROM public.installments
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_installments_accountant_only'; END IF;

  -- Director CANNOT read student_credits (accountant only)
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_credits_accountant_only'; END IF;

  -- Director CANNOT read student_credit_usages (accountant only)
  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_credit_usages_accountant_only'; END IF;

  -- Director CAN read scholarships (director/admin manage includes read via ALL)
  SELECT count(*) INTO readable_count FROM public.scholarships
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'director_must_read_scholarships'; END IF;

  -- Director CANNOT read overdue_alerts (accountant only)
  SELECT count(*) INTO readable_count FROM public.overdue_alerts
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_overdue_alerts_accountant_only'; END IF;

  -- Director cannot see cross-school data
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_foreign_school_payment_methods'; END IF;

  -- DEC-013: detailed student finance records are accountant-only
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_student_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_expenses'; END IF;

  -- Admin in School Alpha: same as director for finance
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false); -- admin user

  -- Admin can manage payment_methods, scholarships
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Admin Method', 'card', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'admin_must_be_able_to_insert_own_school_payment_methods'; END IF;

  -- Admin can read its own school's configuration through the FOR ALL policy.
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 4 THEN RAISE EXCEPTION 'admin_must_read_own_school_payment_methods'; END IF;

  -- Scholarship grants are reserved to the director (DEC-019), not admin.
  BEGIN
    INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by)
    VALUES ('10000000-0000-0000-0000-000000000001',
            '30000000-0000-0000-0000-000000000001', 'partial', 25.00, 'active',
            '00000000-0000-0000-0000-000000000002');
    RAISE EXCEPTION 'admin_must_not_issue_scholarships';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected: only the director can grant scholarships.
  END;

  -- Accountant in School Alpha: reads payment_methods, manages installments, student_credits, overdue_alerts
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);

  -- Accountant reads payment_methods
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 4 THEN RAISE EXCEPTION 'accountant_must_read_own_school_payment_methods'; END IF;

  -- Accountant manages installments (read + write)
  SELECT count(*) INTO readable_count FROM public.installments
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_installments'; END IF;

  BEGIN
    INSERT INTO public.installments (school_id, fee_id, installment_number, total_installments, amount_gnf, due_date, status)
    VALUES ('10000000-0000-0000-0000-000000000001',
            (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            2, 3, 200000, '2027-01-01', 'pending');
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'accountant_must_manage_installments'; END IF;

  -- Accountant manages student_credits (read + write)
  SELECT count(*) INTO readable_count FROM public.student_credits
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_student_credits'; END IF;

  -- Own-tenant credit usage succeeds.
  INSERT INTO public.student_credit_usages (
    credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf, used_by
  ) VALUES (
    '40000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001',
    1000, 49000, auth.uid()
  );
  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_credit_usage'; END IF;

  -- A valid foreign-school credit and payment pair must be rejected.
  BEGIN
    INSERT INTO public.student_credit_usages (
      credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf, used_by
    ) VALUES (
      '40000000-0000-0000-0000-000000000002',
      '50000000-0000-0000-0000-000000000002',
      1000, 49000, auth.uid()
    );
    RAISE EXCEPTION 'accountant_must_not_attach_foreign_credit_usage';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected: the credit/payment pair belongs to another tenant.
  END;

  -- A same-tenant credit cannot be applied to another tenant's payment.
  BEGIN
    INSERT INTO public.student_credit_usages (
      credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf, used_by
    ) VALUES (
      '40000000-0000-0000-0000-000000000001',
      '50000000-0000-0000-0000-000000000002',
      1000, 49000, auth.uid()
    );
    RAISE EXCEPTION 'accountant_must_not_mix_credit_and_payment_tenants';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected: the payment is outside the authenticated tenant.
  END;

  BEGIN
    INSERT INTO public.student_credits (student_id, school_id, original_payment_id, amount_gnf, remaining_balance_gnf)
    VALUES ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
            (SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            25000, 25000);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'accountant_must_manage_student_credits'; END IF;

  -- Accountant reads scholarships (to apply them)
  SELECT count(*) INTO readable_count FROM public.scholarships
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_scholarships'; END IF;

  -- Accountant manages overdue_alerts (read + write)
  SELECT count(*) INTO readable_count FROM public.overdue_alerts
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_overdue_alerts'; END IF;

  BEGIN
    INSERT INTO public.overdue_alerts (payment_id, student_id, school_id, fee_id, days_overdue, amount_overdue_gnf, status)
    VALUES ((SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
            (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            5, 25000, 'sent');
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'accountant_must_manage_overdue_alerts'; END IF;

  -- Accountant is the only role allowed on detailed payments/expenses (own tenant only)
  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_expenses'; END IF;

  -- Keep the Alpha accountant identity active for the cross-tenant denial check.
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

  -- Registrar: NO finance access (no read, no write on any finance table)
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  -- Registrar cannot manage payment_methods
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Registrar Method', 'cash', true, '{}'::jsonb);
    RAISE EXCEPTION 'registrar_must_not_insert_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected
  END;

  -- Registrar CANNOT read payment_accounts
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_payment_methods'; END IF;

  -- Registrar CANNOT read installments
  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_installments'; END IF;

  -- Registrar CANNOT read student_credits
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_student_credits'; END IF;

  -- Registrar CANNOT read scholarships
  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_scholarships'; END IF;

  -- Registrar CANNOT manage overdue_alerts
  BEGIN
    INSERT INTO public.overdue_alerts (payment_id, student_id, school_id, fee_id, days_overdue, amount_overdue_gnf, status)
    VALUES ((SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
            (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            5, 25000, 'sent');
    RAISE EXCEPTION 'registrar_must_not_manage_overdue_alerts';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected
  END;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_overdue_alerts'; END IF;

  -- Registrar cannot see payments/expenses
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_expenses'; END IF;

  -- Teacher: NO finance access
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_installments'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_student_credits'; END IF;

  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_scholarships'; END IF;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_overdue_alerts'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_expenses'; END IF;

  -- Verify policies exist on all tables (exactly one SELECT/ALL policy per table)
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='payment_methods' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 2 THEN
    RAISE EXCEPTION 'payment_methods_must_have_two_policies_select_and_all';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='installments' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'installments_must_have_one_all_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='student_credits' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'student_credits_must_have_one_all_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='student_credit_usages' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'student_credit_usages_must_have_one_all_policy';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='scholarships' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 2 THEN
    RAISE EXCEPTION 'scholarships_must_have_two_policies_select_and_all';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='overdue_alerts' AND 'authenticated'=ANY(roles) AND cmd IN ('SELECT','ALL')) <> 1 THEN
    RAISE EXCEPTION 'overdue_alerts_must_have_one_all_policy';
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
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false); -- director in School Beta
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000002', 'Director Beta Method', 'bank_transfer', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'director_must_be_able_to_insert_own_school_payment_methods'; END IF;

  -- Director manages scholarships
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false);
  BEGIN
    INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by)
    VALUES ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'partial', 30.00, 'active', '00000000-0000-0000-0000-000000000007');
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'director_must_manage_scholarships'; END IF;
END $$;

RESET ROLE;
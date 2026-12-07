-- Behavioral assertions for finance RBAC (payment_methods, installments, student_credits,
-- student_credit_usages, scholarships, overdue_alerts, payments, expenses).
-- Run against PostgreSQL 17 after finance_rbac_test_setup.sql and the base migrations.
--
-- The CI job applies 20261130011800, 20261210000000 and 20261215000000 only. The
-- forward-fix below is the migration under test, so it is applied here (psql runs
-- from the repository root in CI). If the job later lists it explicitly, remove this line.
\i supabase/migrations/20261225000003_fix_finance_rbac_policies.sql

-- Fixture users (setup file): 001 dev, 002 admin (Alpha), 003 accountant (Alpha),
-- 004 registrar (Alpha), 005 teacher (Alpha), 006 admin (Beta), 007 director (Beta),
-- 008 accountant (Beta). Alpha had no director, so one is added here (009).
INSERT INTO public.app_user_roles (user_id, role) VALUES
  ('00000000-0000-0000-0000-000000000009', 'director');
INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id) VALUES
  ('00000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL);

-- The checks run under the `authenticated` role with `request.jwt.claim.sub`
-- impersonating each user. Seeding runs first, as the session owner (bypasses RLS).

-- Seed payment methods per school: 2 in Alpha, 1 in Beta.
INSERT INTO public.payment_methods (school_id, name, type, is_active, config) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Espèces', 'cash', true, '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000001', 'Mobile Money', 'mobile_money', true, '{"provider": "orange"}'),
  ('10000000-0000-0000-0000-000000000002', 'Chèque', 'check', true, '{}'::jsonb)
ON CONFLICT DO NOTHING;

INSERT INTO public.installments (school_id, fee_id, installment_number, total_installments, amount_gnf, due_date, status) VALUES
  ('10000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   1, 3, 200000, '2026-12-01', 'pending')
ON CONFLICT DO NOTHING;

-- One credit per school, with fixed ids so the cross-tenant probes can name them.
INSERT INTO public.student_credits (id, student_id, school_id, original_payment_id, amount_gnf, remaining_balance_gnf) VALUES
  ('c0000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   50000, 50000),
  ('c0000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002',
   (SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000002' LIMIT 1),
   40000, 40000)
ON CONFLICT DO NOTHING;

INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by) VALUES
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'partial', 50.00, 'active',
   '00000000-0000-0000-0000-000000000009')
ON CONFLICT DO NOTHING;

INSERT INTO public.overdue_alerts (payment_id, student_id, school_id, fee_id, days_overdue, amount_overdue_gnf, status) VALUES
  ((SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
   10, 50000, 'sent')
ON CONFLICT DO NOTHING;

-- Payment ids for the credit-usage probes, resolved as owner (RLS would hide Beta's).
SELECT set_config('test.alpha_payment_id',
  (SELECT id::text FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1), false);
SELECT set_config('test.beta_payment_id',
  (SELECT id::text FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000002' LIMIT 1), false);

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
  -- ---------------------------------------------------------------------------
  -- DEV (001): nothing, anywhere
  -- ---------------------------------------------------------------------------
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

  -- ---------------------------------------------------------------------------
  -- Director in Alpha (009): manages school-level configuration (payment methods,
  -- scholarships); reads no per-student financial row.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000009',false);

  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Director Method', 'bank_transfer', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'director_must_be_able_to_insert_own_school_payment_methods'; END IF;

  -- The FOR ALL policy includes SELECT: 2 seeded + 1 inserted.
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 3 THEN RAISE EXCEPTION 'director_must_read_own_school_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_installments_accountant_only'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_credits_accountant_only'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_credit_usages_accountant_only'; END IF;

  SELECT count(*) INTO readable_count FROM public.scholarships
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'director_must_read_scholarships'; END IF;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_overdue_alerts_accountant_only'; END IF;

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_foreign_school_payment_methods'; END IF;

  -- DEC-013: detailed student finance records are accountant-only.
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_student_payments'; END IF;
  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'director_must_not_see_expenses'; END IF;

  -- ---------------------------------------------------------------------------
  -- Admin in Alpha (002): same finance scope as the director.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);

  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Admin Method', 'card', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'admin_must_be_able_to_insert_own_school_payment_methods'; END IF;

  -- 2 seeded + Director Method + Admin Method.
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 4 THEN RAISE EXCEPTION 'admin_must_read_own_school_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.scholarships
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'admin_must_read_scholarships'; END IF;

  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_installments'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_student_credits'; END IF;
  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_overdue_alerts'; END IF;
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_see_student_payments'; END IF;

  -- ---------------------------------------------------------------------------
  -- Accountant in Alpha (003): individual financial data of its own school.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 4 THEN RAISE EXCEPTION 'accountant_must_read_own_school_payment_methods'; END IF;

  -- The accountant reads payment methods but does not manage them.
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Accountant Method', 'other', true, '{}'::jsonb);
    RAISE EXCEPTION 'accountant_must_not_manage_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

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

  SELECT count(*) INTO readable_count FROM public.student_credits
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_student_credits'; END IF;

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

  -- Credit usage: same school and same student on both sides is allowed.
  BEGIN
    INSERT INTO public.student_credit_usages (credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf)
    VALUES ('c0000000-0000-0000-0000-000000000001', current_setting('test.alpha_payment_id')::uuid, 10000, 40000);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'accountant_must_apply_own_school_credit'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_school_credit_usages'; END IF;

  -- Credit usage across schools must be refused, whichever side is foreign.
  BEGIN
    INSERT INTO public.student_credit_usages (credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf)
    VALUES ('c0000000-0000-0000-0000-000000000002', current_setting('test.beta_payment_id')::uuid, 10000, 30000);
    RAISE EXCEPTION 'accountant_must_not_use_foreign_school_credit';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  BEGIN
    INSERT INTO public.student_credit_usages (credit_id, payment_id, amount_used_gnf, remaining_after_use_gnf)
    VALUES ('c0000000-0000-0000-0000-000000000001', current_setting('test.beta_payment_id')::uuid, 10000, 30000);
    RAISE EXCEPTION 'accountant_must_not_attach_foreign_school_payment_to_own_credit';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  SELECT count(*) INTO readable_count FROM public.scholarships
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_scholarships'; END IF;

  -- The accountant reads scholarships but does not grant them.
  BEGIN
    INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by)
    VALUES ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'partial', 20.00, 'revoked',
            '00000000-0000-0000-0000-000000000003');
    RAISE EXCEPTION 'accountant_must_not_grant_scholarships';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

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

  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_payments'; END IF;
  SELECT count(*) INTO readable_count FROM public.expenses
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'accountant_must_see_own_school_expenses'; END IF;

  -- The Alpha accountant must not see Beta data.
  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'alpha_accountant_must_not_see_beta_payment_methods'; END IF;
  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'alpha_accountant_must_not_see_beta_payments'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credits
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'alpha_accountant_must_not_see_beta_student_credits'; END IF;

  -- ---------------------------------------------------------------------------
  -- Accountant in Beta (008): own school only.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000008',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'accountant_cross_school_access_must_be_blocked'; END IF;

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'beta_accountant_must_read_own_school_payment_methods'; END IF;

  SELECT count(*) INTO readable_count FROM public.payments
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'beta_accountant_must_see_own_school_payments'; END IF;

  SELECT count(*) INTO readable_count FROM public.student_credits
    WHERE school_id = '10000000-0000-0000-0000-000000000002';
  IF readable_count <> 1 THEN RAISE EXCEPTION 'beta_accountant_must_read_own_school_student_credits'; END IF;

  -- ---------------------------------------------------------------------------
  -- Registrar (004): no finance access.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);

  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Registrar Method', 'cash', true, '{}'::jsonb);
    RAISE EXCEPTION 'registrar_must_not_insert_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  SELECT count(*) INTO readable_count FROM public.payment_methods
    WHERE school_id = '10000000-0000-0000-0000-000000000001';
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_payment_methods'; END IF;
  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_installments'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_student_credits'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_student_credit_usages'; END IF;
  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_scholarships'; END IF;

  BEGIN
    INSERT INTO public.overdue_alerts (payment_id, student_id, school_id, fee_id, days_overdue, amount_overdue_gnf, status)
    VALUES ((SELECT id FROM public.payments WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
            (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1),
            5, 25000, 'sent');
    RAISE EXCEPTION 'registrar_must_not_manage_overdue_alerts';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_read_overdue_alerts'; END IF;
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_payments'; END IF;
  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'registrar_must_not_see_expenses'; END IF;

  -- ---------------------------------------------------------------------------
  -- Teacher (005): no finance access.
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);

  SELECT count(*) INTO readable_count FROM public.payment_methods;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payment_methods'; END IF;
  SELECT count(*) INTO readable_count FROM public.installments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_installments'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credits;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_student_credits'; END IF;
  SELECT count(*) INTO readable_count FROM public.student_credit_usages;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_student_credit_usages'; END IF;
  SELECT count(*) INTO readable_count FROM public.scholarships;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_scholarships'; END IF;
  SELECT count(*) INTO readable_count FROM public.overdue_alerts;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_overdue_alerts'; END IF;
  SELECT count(*) INTO readable_count FROM public.payments;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_payments'; END IF;
  SELECT count(*) INTO readable_count FROM public.expenses;
  IF readable_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_see_expenses'; END IF;

  -- ---------------------------------------------------------------------------
  -- Policy inventory: the migration leaves exactly the intended policies.
  -- ---------------------------------------------------------------------------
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

-- Beta director (007): the write probes run last because a successful INSERT
-- changes the visible row counts above.
SET ROLE authenticated;
DO $$
DECLARE
  insert_allowed boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000007',false);

  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000002', 'Director Beta Method', 'bank_transfer', true, '{}'::jsonb);
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'beta_director_must_insert_own_school_payment_methods'; END IF;

  BEGIN
    INSERT INTO public.scholarships (school_id, student_id, type, percentage, status, issued_by)
    VALUES ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'partial', 30.00, 'active',
            '00000000-0000-0000-0000-000000000007');
    insert_allowed := true;
  EXCEPTION WHEN insufficient_privilege THEN
    insert_allowed := false;
  END;
  IF NOT insert_allowed THEN RAISE EXCEPTION 'beta_director_must_manage_scholarships'; END IF;

  -- A director cannot write into another school.
  BEGIN
    INSERT INTO public.payment_methods (school_id, name, type, is_active, config)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Foreign Method', 'cash', true, '{}'::jsonb);
    RAISE EXCEPTION 'beta_director_must_not_write_alpha_payment_methods';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;
END $$;

RESET ROLE;

-- Behavioral assertions for financial workflow RLS and payment approval.
-- Run after applying the finance migration to the synthetic PostgreSQL fixture.

DO $$
BEGIN
  IF (SELECT status FROM public.payments
      WHERE id = '50000000-0000-0000-0000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'historic_payment_status_must_remain_unknown';
  END IF;
END
$$;

-- Seed a direction-approved scholarship for read-visibility assertions.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
INSERT INTO public.scholarships (
  school_id, student_id, academic_year_id, type,
  decision_reference, justification, valid_from, valid_until, granted_by
) VALUES (
  '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000001',
  'full',
  'DIR-DEC-2026-001', 'Synthetic decision for PostgreSQL validation',
  '2026-09-01', '2027-08-31',
  '00000000-0000-0000-0000-000000000002'
);
INSERT INTO public.scholarships (
  school_id, student_id, academic_year_id, type,
  decision_reference, justification, valid_from, valid_until, granted_by
) VALUES (
  '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000001',
  'full',
  'DIR-DEC-2025-001', 'Synthetic expired decision fixture',
  '2025-09-01', '2025-12-31',
  '00000000-0000-0000-0000-000000000002'
);

-- A trusted server-side process creates the synthetic credit before client-role tests.
INSERT INTO public.student_credits (
  school_id, student_id, amount_gnf, remaining_gnf, description
) VALUES (
  '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  20, 20, 'Synthetic overpayment'
);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', false);

DO $$
DECLARE
  payment_pending uuid;
  payment_rejected uuid;
  payment_validated uuid;
  actual_total bigint;
  row_count integer;
  affected integer;
  validation_actor uuid;
BEGIN
  -- New payments are pending by default.
  INSERT INTO public.payments (school_id, student_id, fee_id, montant_gnf)
  VALUES (
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    50
  ) RETURNING id INTO payment_validated;

  IF (SELECT status FROM public.payments WHERE id = payment_validated) IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'new_payment_must_start_pending';
  END IF;

  -- An accountant may validate; the actor and timestamp are server-assigned.
  UPDATE public.payments SET status = 'validated' WHERE id = payment_validated;
  SELECT validated_by INTO validation_actor FROM public.payments WHERE id = payment_validated;
  IF validation_actor IS DISTINCT FROM auth.uid()
     OR (SELECT validated_at FROM public.payments WHERE id = payment_validated) IS NULL THEN
    RAISE EXCEPTION 'payment_validation_must_record_actor_and_timestamp';
  END IF;

  BEGIN
    UPDATE public.payments SET montant_gnf = 999 WHERE id = payment_validated;
    RAISE EXCEPTION 'validated_payment_amount_was_mutable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.payments WHERE id = payment_validated;
    RAISE EXCEPTION 'accountant_deleted_financial_payment_record';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  INSERT INTO public.payments (school_id, student_id, fee_id, montant_gnf)
  VALUES (
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    30
  ) RETURNING id INTO payment_rejected;

  -- Rejecting without a reason must fail.
  BEGIN
    UPDATE public.payments SET status = 'rejected' WHERE id = payment_rejected;
    RAISE EXCEPTION 'payment_rejection_without_reason_was_allowed';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  UPDATE public.payments
  SET status = 'rejected', rejection_reason = 'Justificatif non conforme'
  WHERE id = payment_rejected;

  INSERT INTO public.payments (school_id, student_id, fee_id, montant_gnf)
  VALUES (
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    70
  ) RETURNING id INTO payment_pending;

  IF (SELECT status FROM public.payments WHERE id = payment_pending) IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'unvalidated_payment_must_remain_pending';
  END IF;
  PERFORM set_config('univia.test.pending_payment_id', payment_pending::text, false);

  -- Only legacy unknown and explicitly validated payments count as collected.
  SELECT coalesce(sum(montant_gnf), 0) INTO actual_total
  FROM public.payments
  WHERE school_id = '10000000-0000-0000-0000-000000000001'
    AND (status IS NULL OR status = 'validated');
  IF actual_total <> 150 THEN
    RAISE EXCEPTION 'pending_or_rejected_payment_counted_as_collected: %', actual_total;
  END IF;

  -- Credits and usage history are accountant-only, tenant scoped.
  BEGIN
    UPDATE public.student_credits SET remaining_gnf = 0;
    RAISE EXCEPTION 'accountant_was_allowed_to_mutate_credit_balance';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT count(*) INTO row_count FROM public.student_credits;
  IF row_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_own_student_credits'; END IF;
  SELECT count(*) INTO row_count FROM public.scholarships;
  IF row_count <> 1 THEN RAISE EXCEPTION 'accountant_must_read_approved_scholarships'; END IF;

END
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
DECLARE
  row_count integer;
  payment_pending uuid;
BEGIN
  SELECT count(*) INTO row_count FROM public.payments;
  IF row_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_finance_payments'; END IF;
  SELECT count(*) INTO row_count FROM public.student_credits;
  IF row_count <> 0 THEN RAISE EXCEPTION 'director_must_not_read_student_credit_balances'; END IF;
  SELECT count(*) INTO row_count FROM public.scholarships;
  IF row_count <> 1 THEN RAISE EXCEPTION 'director_must_read_own_scholarship_decisions'; END IF;
  BEGIN
    UPDATE public.scholarships SET justification = 'rewritten decision';
    RAISE EXCEPTION 'director_rewrote_historical_scholarship_decision';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.scholarships
  SET status = 'revoked', revocation_reason = 'Synthetic revocation test'
  WHERE decision_reference = 'DIR-DEC-2026-001';
  IF NOT FOUND THEN RAISE EXCEPTION 'director_cannot_revoke_scholarship'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.scholarships
    WHERE decision_reference = 'DIR-DEC-2026-001'
      AND revoked_by = auth.uid() AND revoked_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'scholarship_revocation_audit_missing'; END IF;

  RESET ROLE;
  SET ROLE service_role;
  PERFORM set_config('request.jwt.claim.role', 'service_role', false);
  UPDATE public.scholarships
  SET status = 'expired'
  WHERE decision_reference = 'DIR-DEC-2025-001';
  IF NOT FOUND THEN RAISE EXCEPTION 'service_role_cannot_expire_ended_scholarship'; END IF;
  RESET ROLE;
  SET ROLE authenticated;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', false);

  payment_pending := current_setting('univia.test.pending_payment_id')::uuid;
  UPDATE public.payments SET status = 'validated' WHERE id = payment_pending;
  IF FOUND THEN
    RAISE EXCEPTION 'director_was_allowed_to_validate_payment';
  END IF;
END
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
DO $$
DECLARE row_count integer;
BEGIN
  SELECT count(*) INTO row_count FROM public.payments;
  IF row_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_student_finance_payments'; END IF;
  SELECT count(*) INTO row_count FROM public.student_credits;
  IF row_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_student_credit_balances'; END IF;
  SELECT count(*) INTO row_count FROM public.scholarships;
  IF row_count <> 0 THEN RAISE EXCEPTION 'admin_must_not_read_scholarship_decisions'; END IF;
  BEGIN
    INSERT INTO public.scholarships (
      school_id, student_id, academic_year_id, type, granted_by
    ) VALUES (
      '10000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000001',
      'full',
      auth.uid()
    );
    RAISE EXCEPTION 'admin_was_allowed_to_grant_scholarship';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000005', false);
DO $$
DECLARE row_count integer;
BEGIN
  SELECT count(*) INTO row_count FROM public.payments;
  IF row_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_read_foreign_tenant_payments'; END IF;
  SELECT count(*) INTO row_count FROM public.student_credits;
  IF row_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_read_foreign_tenant_credits'; END IF;
END
$$;

RESET ROLE;
SELECT 'Finance approval and confidentiality assertions passed' AS result;

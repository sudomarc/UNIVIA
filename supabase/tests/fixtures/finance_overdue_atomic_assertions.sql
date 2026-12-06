-- Atomic delivery test: a replay must return the first notification ID,
-- and must not increment attempts or create another notification.
DO $$
DECLARE
  v_reminder_id uuid := gen_random_uuid();
  v_future_reminder_id uuid := gen_random_uuid();
  v_first jsonb;
  v_second jsonb;
  v_future jsonb;
  v_notification_id uuid;
  v_count bigint;
  v_attempts integer;
  v_result text;
BEGIN
  IF has_function_privilege(
    'authenticated',
    'public.send_finance_overdue_accountant_notification(uuid,uuid)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_finance_delivery_rpc';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.send_finance_overdue_accountant_notification(uuid,uuid)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role_must_execute_finance_delivery_rpc';
  END IF;

  INSERT INTO public.finance_reminders (
    id, school_id, recipient_type, recipient_user_id, channel, reason,
    result, attempts, metadata, idempotency_key
  ) VALUES (
    v_reminder_id, '10000000-0000-0000-0000-000000000001',
    'accountant', '00000000-0000-0000-0000-000000000004',
    'in_app', 'echeance_depassee', 'pending', 0,
    '{"period":"2026-12-05","count":2}'::jsonb,
    'atomic-accountant-reminder-001'
  );

  INSERT INTO public.finance_reminders (
    id, school_id, recipient_type, recipient_user_id, channel, reason,
    result, attempts, next_attempt_at, metadata, idempotency_key
  ) VALUES (
    v_future_reminder_id, '10000000-0000-0000-0000-000000000001',
    'accountant', '00000000-0000-0000-0000-000000000004',
    'in_app', 'echeance_depassee', 'failed', 1,
    now() + interval '1 hour', '{"period":"2026-12-05","count":1}'::jsonb,
    'atomic-accountant-reminder-002'
  );

  SET LOCAL ROLE service_role;
  v_first := public.send_finance_overdue_accountant_notification(
    v_reminder_id, '10000000-0000-0000-0000-000000000001'
  );
  v_second := public.send_finance_overdue_accountant_notification(
    v_reminder_id, '10000000-0000-0000-0000-000000000001'
  );
  v_future := public.send_finance_overdue_accountant_notification(
    v_future_reminder_id, '10000000-0000-0000-0000-000000000001'
  );
  RESET ROLE;

  IF coalesce((v_first ->> 'sent')::boolean, false) IS NOT TRUE
     OR coalesce((v_second ->> 'sent')::boolean, false) IS NOT TRUE
     OR (v_first ->> 'notification_id') IS DISTINCT FROM (v_second ->> 'notification_id') THEN
    RAISE EXCEPTION 'accountant_notification_replay_must_return_original_id: %, %', v_first, v_second;
  END IF;

  v_notification_id := (v_first ->> 'notification_id')::uuid;
  SELECT count(*) INTO v_count
  FROM public.user_notifications
  WHERE id = v_notification_id
    AND user_id = '00000000-0000-0000-0000-000000000004'
    AND school_id = '10000000-0000-0000-0000-000000000001';
  IF v_count <> 1 THEN RAISE EXCEPTION 'one_notification_must_be_created'; END IF;

  SELECT attempts, result, notification_id
    INTO v_attempts, v_result, v_notification_id
  FROM public.finance_reminders
  WHERE id = v_reminder_id;
  IF v_attempts <> 1 OR v_result <> 'sent' OR v_notification_id IS NULL THEN
    RAISE EXCEPTION 'sent_reminder_state_must_be_persisted_once';
  END IF;

  IF v_future ->> 'error_code' <> 'retry_not_due' THEN
    RAISE EXCEPTION 'future_retry_must_be_deferred: %', v_future;
  END IF;
  SELECT count(*) INTO v_count
  FROM public.user_notifications
  WHERE user_id = '00000000-0000-0000-0000-000000000004';
  IF v_count <> 1 THEN RAISE EXCEPTION 'future_retry_must_not_send_early'; END IF;
END;
$$;

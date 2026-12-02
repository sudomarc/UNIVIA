-- Assertions for service-role-only notification RPCs and user notification grants.
DO $$
DECLARE
  notification_id uuid;
  visible_count bigint;
BEGIN
  IF has_function_privilege('authenticated',
    'public.send_notification(uuid,text,jsonb,notification_channel[],notification_priority,uuid,text,text,uuid)',
    'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_send_notification';
  END IF;
  IF has_function_privilege('authenticated',
    'public.log_system_event(text,event_category,text,text,uuid,text,uuid,jsonb,uuid,uuid)',
    'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_log_system_event';
  END IF;
  IF NOT has_function_privilege('service_role',
    'public.send_notification(uuid,text,jsonb,notification_channel[],notification_priority,uuid,text,text,uuid)',
    'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_send_notification';
  END IF;
  IF NOT has_function_privilege('service_role',
    'public.log_system_event(text,event_category,text,text,uuid,text,uuid,jsonb,uuid,uuid)',
    'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_log_system_event';
  END IF;

  IF has_table_privilege('authenticated', 'public.user_notifications', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated_must_not_insert_notifications_directly';
  END IF;
  IF has_table_privilege('authenticated', 'public.system_event_log', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated_must_not_insert_system_events_directly';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.user_notifications', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.user_notifications', 'read_at', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated_must_update_notification_read_state';
  END IF;
  IF has_column_privilege('authenticated', 'public.user_notifications', 'body', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.user_notifications', 'data', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.user_notifications', 'school_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated_must_not_modify_notification_content_or_tenant';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_notifications'
      AND policyname = 'system insert notifications'
  ) THEN
    RAISE EXCEPTION 'direct_notification_insert_policy_must_not_exist';
  END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE notification_id uuid;
BEGIN
  notification_id := public.send_notification(
    '00000000-0000-0000-0000-000000000001',
    'support.ticket.created',
    '{"reference":"SUP-TEST","status":"nouveau"}'::jsonb,
    ARRAY['in_app']::notification_channel[],
    'normal'::notification_priority,
    '10000000-0000-0000-0000-000000000001',
    '/school-a/support',
    'Voir le support',
    NULL
  );
  IF notification_id IS NULL THEN RAISE EXCEPTION 'trusted_notification_send_failed'; END IF;

  -- Service-side callers still cannot cross the recipient/tenant boundary.
  BEGIN
    PERFORM public.send_notification(
      '00000000-0000-0000-0000-000000000002',
      'support.ticket.created',
      '{"reference":"SUP-CROSS","status":"nouveau"}'::jsonb,
      ARRAY['in_app']::notification_channel[],
      'normal'::notification_priority,
      '10000000-0000-0000-0000-000000000001',
      '/school-a/support',
      'Voir le support',
      NULL
    );
    RAISE EXCEPTION 'cross_tenant_notification_unexpectedly_succeeded'
      USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;

  PERFORM public.log_system_event(
    'support.test', 'communication'::event_category,
    'synthetic notification RPC test', 'info',
    '00000000-0000-0000-0000-000000000001', 'user',
    '10000000-0000-0000-0000-000000000001',
    '{}'::jsonb, NULL, NULL
  );
END;
$$;
RESET ROLE;

SET ROLE authenticated;
DO $$
DECLARE visible_count bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
  SELECT count(id) INTO visible_count FROM public.user_notifications;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'user_must_read_only_own_notifications'; END IF;
  SELECT count(id) INTO visible_count FROM public.system_event_log;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_must_not_read_school_event_log'; END IF;

  UPDATE public.user_notifications
  SET status = 'read', read_at = now()
  WHERE user_id = '00000000-0000-0000-0000-000000000001';
  IF NOT FOUND THEN RAISE EXCEPTION 'user_must_update_own_read_state'; END IF;

  BEGIN
    UPDATE public.user_notifications SET status = 'sent'
    WHERE user_id = '00000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'user_unexpectedly_changed_delivery_state' USING ERRCODE = 'P0002';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.user_notifications (
      user_id, school_id, title, body, channel, priority, status
    ) VALUES (
      '00000000-0000-0000-0000-000000000002',
      '10000000-0000-0000-0000-000000000002',
      'spoof', 'spoof', 'in_app', 'normal', 'pending'
    );
    RAISE EXCEPTION 'user_unexpectedly_inserted_notification' USING ERRCODE = 'P0002';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  SELECT count(id) INTO visible_count FROM public.user_notifications;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'other_user_must_not_read_notification'; END IF;
  SELECT count(id) INTO visible_count FROM public.system_event_log;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'same_school_director_must_read_event_log'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
  SELECT count(id) INTO visible_count FROM public.system_event_log;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'cross_tenant_admin_must_not_read_event_log'; END IF;
END;
$$;
RESET ROLE;

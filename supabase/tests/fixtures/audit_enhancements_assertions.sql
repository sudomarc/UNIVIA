-- Behavioral and privilege assertions for audit enhancement migration.
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, service_role;

DO $$
BEGIN
  IF has_table_privilege('authenticated', 'public.audit_logs', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated_must_not_have_table_level_select';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.audit_logs', 'action', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.audit_logs', 'school_id', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated_must_read_safe_audit_summary_columns';
  END IF;
  IF has_column_privilege('authenticated', 'public.audit_logs', 'old_data', 'SELECT')
     OR has_column_privilege('authenticated', 'public.audit_logs', 'new_data', 'SELECT')
     OR has_column_privilege('authenticated', 'public.audit_logs', 'ip_address', 'SELECT')
     OR has_column_privilege('authenticated', 'public.audit_logs', 'user_agent', 'SELECT')
     OR has_column_privilege('authenticated', 'public.audit_logs', 'correlation_id', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated_must_not_read_sensitive_audit_columns';
  END IF;

  IF has_function_privilege('authenticated',
    'private.log_support_action(uuid,text,text,text,uuid,text,jsonb,jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated',
    'private.log_auth_event(text,uuid,text,inet,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_audit_write_functions';
  END IF;
  IF NOT has_function_privilege('service_role',
    'private.log_support_action(uuid,text,text,text,uuid,text,jsonb,jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('service_role',
    'private.log_auth_event(text,uuid,text,inet,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_audit_write_functions';
  END IF;

  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'audit_logs'
      AND cmd IN ('SELECT', 'ALL') AND 'authenticated' = ANY(roles)
  ) <> 1 THEN
    RAISE EXCEPTION 'audit_logs_must_have_one_select_policy';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'audit_logs'
      AND policyname = 'dev full audit access'
  ) THEN
    RAISE EXCEPTION 'platform_dev_audit_policy_must_not_exist';
  END IF;
END;
$$;

SET ROLE authenticated;
DO $$
DECLARE visible_count bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
  SELECT count(action) INTO visible_count FROM public.audit_logs;
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_must_not_read_school_audit'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  SELECT count(*) INTO visible_count FROM public.audit_logs;
  IF visible_count <> 1 THEN RAISE EXCEPTION 'school_a_must_read_only_own_audit'; END IF;
END;
$$;
RESET ROLE;

SET ROLE service_role;
DO $$
DECLARE logged_id uuid;
BEGIN
  logged_id := private.log_support_action(
    '00000000-0000-0000-0000-000000000001',
    'dev',
    'SUPPORT_ACCESS_GRANTED',
    'support_grants',
    '40000000-0000-0000-0000-000000000001',
    'synthetic test',
    NULL,
    '{"approved":true}'::jsonb
  );
  IF logged_id IS NULL THEN RAISE EXCEPTION 'audit_rpc_must_return_inserted_id'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE id = logged_id
      AND actor_id = '00000000-0000-0000-0000-000000000001'
      AND actor_role = 'dev'
  ) THEN
    RAISE EXCEPTION 'audit_rpc_must_preserve_verified_actor_identity';
  END IF;
END;
$$;
RESET ROLE;

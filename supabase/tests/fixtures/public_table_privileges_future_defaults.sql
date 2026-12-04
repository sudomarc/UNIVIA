-- CI-only test: objects created after the ACL migration must not inherit
-- client grants, while service_role defaults remain unchanged.
-- Covers tables, views, sequences, and functions.

-- Table
CREATE TABLE public.future_acl_probe_table (id bigint primary key);
-- View
CREATE VIEW public.future_acl_probe_view AS SELECT * FROM public.future_acl_probe_table;
-- Sequence
CREATE SEQUENCE public.future_acl_probe_seq;
-- Function
CREATE FUNCTION public.future_acl_probe_func() RETURNS void LANGUAGE sql AS $$ SELECT 1; $$;
-- PostgreSQL auto-grants EXECUTE to PUBLIC on CREATE FUNCTION; revoke it
REVOKE EXECUTE ON FUNCTION public.future_acl_probe_func() FROM PUBLIC;

DO $$
BEGIN
  -- ========================================================================
  -- TABLE: anon must receive NO privileges
  -- ========================================================================
  IF has_table_privilege('anon', 'public.future_acl_probe_table', 'SELECT')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'INSERT')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'UPDATE')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'DELETE')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'REFERENCES')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'TRIGGER')
     OR has_table_privilege('anon', 'public.future_acl_probe_table', 'MAINTAIN') THEN
    RAISE EXCEPTION 'anon_received_future_table_privileges';
  END IF;

  -- TABLE: authenticated must receive NO privileges (not even DML)
  IF has_table_privilege('authenticated', 'public.future_acl_probe_table', 'SELECT')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'INSERT')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'DELETE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'REFERENCES')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'TRIGGER')
     OR has_table_privilege('authenticated', 'public.future_acl_probe_table', 'MAINTAIN') THEN
    RAISE EXCEPTION 'authenticated_received_future_table_privileges';
  END IF;

  -- TABLE: service_role must retain DML defaults
  IF NOT (
    has_table_privilege('service_role', 'public.future_acl_probe_table', 'SELECT')
    AND has_table_privilege('service_role', 'public.future_acl_probe_table', 'INSERT')
    AND has_table_privilege('service_role', 'public.future_acl_probe_table', 'UPDATE')
    AND has_table_privilege('service_role', 'public.future_acl_probe_table', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'service_role_default_table_privileges_were_changed';
  END IF;

  -- ========================================================================
  -- VIEW: same as table for privilege checking purposes
  -- ========================================================================
  IF has_table_privilege('anon', 'public.future_acl_probe_view', 'SELECT') THEN
    RAISE EXCEPTION 'anon_received_future_view_privileges';
  END IF;

  IF has_table_privilege('authenticated', 'public.future_acl_probe_view', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated_received_future_view_privileges';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.future_acl_probe_view', 'SELECT') THEN
    RAISE EXCEPTION 'service_role_default_view_privileges_were_changed';
  END IF;

  -- ========================================================================
  -- SEQUENCE: anon must receive NO privileges
  -- ========================================================================
  IF has_sequence_privilege('anon', 'public.future_acl_probe_seq', 'USAGE')
     OR has_sequence_privilege('anon', 'public.future_acl_probe_seq', 'SELECT')
     OR has_sequence_privilege('anon', 'public.future_acl_probe_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'anon_received_future_sequence_privileges';
  END IF;

  -- SEQUENCE: authenticated may have USAGE/SELECT for serial/identity columns
  -- but must NOT have UPDATE (setval) privilege
  IF has_sequence_privilege('authenticated', 'public.future_acl_probe_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated_received_future_sequence_update_privilege';
  END IF;

  -- SEQUENCE: service_role must retain full privileges
  IF NOT (
    has_sequence_privilege('service_role', 'public.future_acl_probe_seq', 'USAGE')
    AND has_sequence_privilege('service_role', 'public.future_acl_probe_seq', 'SELECT')
    AND has_sequence_privilege('service_role', 'public.future_acl_probe_seq', 'UPDATE')
  ) THEN
    RAISE EXCEPTION 'service_role_default_sequence_privileges_were_changed';
  END IF;

  -- ========================================================================
  -- FUNCTION: anon must receive NO privileges
  -- ========================================================================
  IF has_function_privilege('anon', 'public.future_acl_probe_func()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon_received_future_function_privileges';
  END IF;

  -- FUNCTION: authenticated must receive NO privileges on public schema functions
  IF has_function_privilege('authenticated', 'public.future_acl_probe_func()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated_received_future_function_privileges';
  END IF;

  -- FUNCTION: service_role must retain EXECUTE
  IF NOT has_function_privilege('service_role', 'public.future_acl_probe_func()', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_default_function_privileges_were_changed';
  END IF;
END;
$$;
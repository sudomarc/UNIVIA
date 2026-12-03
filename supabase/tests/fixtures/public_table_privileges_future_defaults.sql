-- CI-only test: a table created after the ACL migration must not inherit
-- client grants, while service_role defaults remain unchanged.
CREATE TABLE public.future_acl_probe (id bigint primary key);

DO $$
BEGIN
  IF has_table_privilege('anon', 'public.future_acl_probe', 'SELECT')
     OR has_table_privilege('anon', 'public.future_acl_probe', 'INSERT')
     OR has_table_privilege('anon', 'public.future_acl_probe', 'UPDATE')
     OR has_table_privilege('anon', 'public.future_acl_probe', 'DELETE') THEN
    RAISE EXCEPTION 'anon_received_future_table_privileges';
  END IF;

  IF has_table_privilege('authenticated', 'public.future_acl_probe', 'SELECT')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'INSERT')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'DELETE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'REFERENCES')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'TRIGGER')
     OR has_table_privilege('authenticated', 'public.future_acl_probe', 'MAINTAIN') THEN
    RAISE EXCEPTION 'authenticated_received_future_table_privileges';
  END IF;

  IF NOT (
    has_table_privilege('service_role', 'public.future_acl_probe', 'SELECT')
    AND has_table_privilege('service_role', 'public.future_acl_probe', 'INSERT')
    AND has_table_privilege('service_role', 'public.future_acl_probe', 'UPDATE')
    AND has_table_privilege('service_role', 'public.future_acl_probe', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'service_role_default_privileges_were_changed';
  END IF;
END;
$$;

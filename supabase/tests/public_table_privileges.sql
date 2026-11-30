-- Read-only post-migration assertions for public table ACLs.
-- Run after 20261130010500_restrict_public_table_acl_defaults.sql is installed.
-- This script performs catalog reads only and creates or modifies no objects/data.

DO $$
DECLARE
  required_table text;
BEGIN
  -- anon must not receive any table privilege in public, directly, through
  -- role membership, or through PUBLIC.
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        has_table_privilege('anon', c.oid, 'SELECT')
        OR has_table_privilege('anon', c.oid, 'INSERT')
        OR has_table_privilege('anon', c.oid, 'UPDATE')
        OR has_table_privilege('anon', c.oid, 'DELETE')
        OR has_table_privilege('anon', c.oid, 'TRUNCATE')
        OR has_table_privilege('anon', c.oid, 'REFERENCES')
        OR has_table_privilege('anon', c.oid, 'TRIGGER')
        OR has_table_privilege('anon', c.oid, 'MAINTAIN')
      )
  ) THEN
    RAISE EXCEPTION 'anon_must_not_have_table_privileges_in_public';
  END IF;

  -- authenticated may keep its existing DML grants, but never table-
  -- structure or maintenance privileges.
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        has_table_privilege('authenticated', c.oid, 'TRUNCATE')
        OR has_table_privilege('authenticated', c.oid, 'REFERENCES')
        OR has_table_privilege('authenticated', c.oid, 'TRIGGER')
        OR has_table_privilege('authenticated', c.oid, 'MAINTAIN')
      )
  ) THEN
    RAISE EXCEPTION 'authenticated_must_not_have_structural_table_privileges_in_public';
  END IF;

  -- No default client grants may be reintroduced for tables created by
  -- postgres in public. service_role defaults are outside this assertion.
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'r'
      AND acl.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
  ) THEN
    RAISE EXCEPTION 'client_table_default_privileges_must_be_empty_in_public';
  END IF;

  -- Preserve the DML currently granted to authenticated on the seven
  -- operational tables; RLS continues to constrain which rows are usable.
  FOREACH required_table IN ARRAY ARRAY[
    'attendance', 'classes', 'courses', 'expenses', 'fees', 'payments', 'students'
  ] LOOP
    IF to_regclass(format('public.%I', required_table)) IS NULL THEN
      RAISE EXCEPTION 'required_public_table_missing_%', required_table;
    END IF;

    IF NOT (
      has_table_privilege('authenticated', format('public.%I', required_table), 'SELECT')
      AND has_table_privilege('authenticated', format('public.%I', required_table), 'INSERT')
      AND has_table_privilege('authenticated', format('public.%I', required_table), 'UPDATE')
      AND has_table_privilege('authenticated', format('public.%I', required_table), 'DELETE')
    ) THEN
      RAISE EXCEPTION 'authenticated_dml_grants_changed_for_%', required_table;
    END IF;
  END LOOP;
END;
$$;

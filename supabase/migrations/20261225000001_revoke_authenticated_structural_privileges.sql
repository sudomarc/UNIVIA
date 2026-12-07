-- Revoke dangerous structural privileges from authenticated role across all objects.
--
-- This migration extends 20261130010500_restrict_public_table_acl_defaults.sql
-- to cover all object types: tables, partitioned tables, views, materialized
-- views, foreign tables, sequences, functions, and schemas.
--
-- RLS controls row access but does not restrict TRUNCATE, REFERENCES, TRIGGER
-- or MAINTAIN on tables. Sequences must not be alterable by client roles.
-- Functions must not expose dangerous operations via SECURITY DEFINER RPC.
-- The service_role default privileges are intentionally unchanged.

begin;

-- ============================================================================
-- 1. TABLES, PARTITIONED TABLES, VIEWS, MATERIALIZED VIEWS, FOREIGN TABLES
-- ============================================================================

-- Revoke all structural/maintenance privileges from authenticated on all
-- table-like objects in the public schema. This covers r (table), p (partitioned
-- table), v (view), m (materialized view), f (foreign table).
-- DML privileges (SELECT, INSERT, UPDATE, DELETE) are preserved where explicitly
-- granted by individual migrations; this REVOKE only removes the structural set.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON ALL TABLES IN SCHEMA public
  FROM authenticated;

-- anon must have no table privileges whatsoever in public.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

-- ============================================================================
-- 2. SEQUENCES
-- ============================================================================

-- PostgreSQL sequence privileges: USAGE (currval/nextval), SELECT (read currval),
-- UPDATE (setval). There is no ALTER/DROP privilege - those are DDL by ownership.
-- Authenticated needs USAGE and SELECT for serial/identity columns, but NOT UPDATE
-- (which allows setval()). anon gets nothing.
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- Authenticated retains USAGE and SELECT for normal ID generation, but loses UPDATE.
REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM authenticated;

-- ============================================================================
-- 3. FUNCTIONS AND PROCEDURES
-- ============================================================================

-- Revoke EXECUTE on all functions/procedures in public from anon.
-- Only explicitly granted functions (typically in private schema with
-- SECURITY DEFINER) should be executable by authenticated.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Authenticated retains EXECUTE only on functions explicitly granted by
-- migrations (e.g., private.* RPC functions). The public schema should not
-- contain user-callable functions; if any exist, they are revoked here.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;

-- Keep the small set of public RPCs which already have explicit authenticated
-- grants and enforce tenant/role/capability checks in their own SECURITY DEFINER
-- or guarded implementation. Unapproved and legacy RPCs remain revoked.
DO $$
DECLARE
  rpc regprocedure;
BEGIN
  FOREACH rpc IN ARRAY ARRAY[
    to_regprocedure('public.get_current_school_settings()'),
    to_regprocedure('public.transition_application(uuid,text,text,uuid,uuid[])'),
    to_regprocedure('public.verify_application_document(uuid,text,text,uuid)'),
    to_regprocedure('public.convert_application_to_student(uuid,uuid,uuid,uuid)'),
    to_regprocedure('public.submit_candidate_application(uuid,jsonb,uuid)'),
    to_regprocedure('public.count_active_program_applications(uuid)'),
    to_regprocedure('public.modify_published_student_result(uuid,text,numeric,integer,text)'),
    to_regprocedure('public.validate_academic_rule(uuid,text,uuid)')
  ]
  LOOP
    IF rpc IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', rpc);
    END IF;
  END LOOP;
END;
$$;

-- ============================================================================
-- 4. SCHEMAS
-- ============================================================================

-- Authenticated must not create objects in public. USAGE is required for
-- accessing objects within the schema; CREATE is structural and must be revoked.
REVOKE CREATE ON SCHEMA public FROM authenticated;

-- anon must have no schema privileges.
REVOKE ALL ON SCHEMA public FROM anon;

-- The private schema is for internal SECURITY DEFINER functions only.
-- Authenticated needs USAGE to call granted functions; CREATE must be revoked.
REVOKE CREATE ON SCHEMA private FROM authenticated;
REVOKE ALL ON SCHEMA private FROM anon;

-- ============================================================================
-- 5. DEFAULT PRIVILEGES (FUTURE OBJECTS)
-- ============================================================================

-- Tables created by postgres in public must receive no implicit client grants.
-- Future migrations must explicitly grant required DML after defining RLS.
-- The service_role default privileges are intentionally unchanged.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;

-- Sequences created by postgres in public must not grant structural privileges to clients.
-- anon: NO privileges (revoke ALL: USAGE, SELECT, UPDATE)
-- authenticated: USAGE and SELECT are permitted for serial/identity;
--   UPDATE (setval) is structural and must be revoked.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE UPDATE ON SEQUENCES FROM authenticated;

-- PostgreSQL grants EXECUTE to PUBLIC globally by default for every new function.
-- A schema-scoped default revoke cannot remove that global default grant, so
-- revoke it at the postgres role level. Do not modify service_role-specific
-- defaults: migrations must explicitly grant EXECUTE to service_role only on
-- server functions that require it.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Functions created by postgres in public must not be executable by client roles.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- Types created by postgres in public must not grant USAGE to clients.
-- (Types are typically not granted to PUBLIC by default, but we ensure it.)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE USAGE ON TYPES FROM anon, authenticated;

-- Schemas created by postgres: no default client privileges.
-- (PostgreSQL does not support ALTER DEFAULT PRIVILEGES FOR ROLE ... ON SCHEMAS)

-- ============================================================================
-- 6. PUBLIC ROLE (IMPLICIT GRANTS)
-- ============================================================================

-- Ensure no privileges are granted to PUBLIC on any object in public or private.
-- This prevents implicit access through the PUBLIC pseudo-role.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

REVOKE ALL ON ALL TABLES IN SCHEMA private FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA private FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- PUBLIC receives no schema privileges, but authenticated needs USAGE to
-- resolve PostgREST objects. CREATE remains revoked; private USAGE is limited
-- to calling explicitly granted private SECURITY DEFINER functions.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
-- service_role also needs direct schema USAGE after PUBLIC inheritance is removed.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT USAGE ON SCHEMA private TO service_role;

-- ============================================================================
-- 7. VERIFICATION: SERVICE_ROLE IS NOT GIVEN IMPLICIT FUNCTION ACCESS
-- ============================================================================
-- No service_role-specific default privilege is changed. Existing
-- service_role default ACL entries are preserved; server functions must
-- receive explicit EXECUTE grants in the migration that defines them.

commit;

-- ============================================================================
-- POST-MIGRATION VERIFICATION QUERIES (run manually to verify)
-- ============================================================================
-- -- Check anon has no table privileges
-- SELECT c.relname, has_table_privilege('anon', c.oid, 'SELECT') AS has_select
-- FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
-- WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f');
--
-- -- Check authenticated has no structural table privileges
-- SELECT c.relname,
--        has_table_privilege('authenticated', c.oid, 'TRUNCATE') AS has_truncate,
--        has_table_privilege('authenticated', c.oid, 'REFERENCES') AS has_references,
--        has_table_privilege('authenticated', c.oid, 'TRIGGER') AS has_trigger,
--        has_table_privilege('authenticated', c.oid, 'MAINTAIN') AS has_maintain
-- FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
-- WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f');
--
-- -- Check sequences (authenticated should have USAGE, SELECT but NOT UPDATE)
-- SELECT c.relname,
--        has_sequence_privilege('authenticated', c.oid, 'USAGE') AS has_usage,
--        has_sequence_privilege('authenticated', c.oid, 'SELECT') AS has_select,
--        has_sequence_privilege('authenticated', c.oid, 'UPDATE') AS has_update
-- FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
-- WHERE n.nspname = 'public' AND c.relkind = 'S';
--
-- -- Check default privileges
-- SELECT * FROM pg_default_acl
-- WHERE defaclrole = 'postgres'::regrole
--   AND defaclnamespace = 'public'::regnamespace
--   AND defaclobjtype IN ('r','S','f','T')
--   AND (aclexplode(defaclacl)).grantee IN (0, 'anon'::regrole, 'authenticated'::regrole);

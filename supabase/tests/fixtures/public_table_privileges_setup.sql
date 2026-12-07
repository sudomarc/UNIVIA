-- Synthetic PostgreSQL fixture for the public table ACL migration.
-- This file is used only by CI against an ephemeral PostgreSQL service.
-- Models the over-granted state observed before the corrective migration,
-- covering ALL object types: tables, views, materialized views, partitioned
-- tables, foreign tables, sequences, functions, schemas.
DO $$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Create private schema (used for SECURITY DEFINER functions)
CREATE SCHEMA IF NOT EXISTS private;

-- Functions in private schema (SECURITY DEFINER, granted to authenticated)
CREATE FUNCTION private.safe_function() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1; $$;
CREATE FUNCTION private.another_safe_function(p integer) RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT p; $$;

-- Tables (relkind = 'r')
CREATE TABLE public.attendance (id bigint primary key);
CREATE TABLE public.classes (id bigint primary key);
CREATE TABLE public.courses (id bigint primary key);
CREATE TABLE public.expenses (id bigint primary key);
CREATE TABLE public.fees (id bigint primary key);
CREATE TABLE public.payments (id bigint primary key);
CREATE TABLE public.students (id bigint primary key);

-- Views (relkind = 'v')
CREATE VIEW public.attendance_view AS SELECT * FROM public.attendance;
CREATE VIEW public.classes_view AS SELECT * FROM public.classes;

-- Materialized views (relkind = 'm')
CREATE MATERIALIZED VIEW public.attendance_mv AS SELECT * FROM public.attendance;
CREATE MATERIALIZED VIEW public.classes_mv AS SELECT * FROM public.classes;

-- Partitioned table (relkind = 'p')
CREATE TABLE public.partitioned_demo (id bigint, created timestamptz) PARTITION BY RANGE (created);
CREATE TABLE public.partitioned_demo_2026 PARTITION OF public.partitioned_demo FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');

-- Foreign table (relkind = 'f') - requires postgres_fdw, skip if not available
-- CREATE FOREIGN TABLE ... (omitted as postgres_fdw not in test image)

-- Sequences (relkind = 'S')
CREATE SEQUENCE public.attendance_seq;
CREATE SEQUENCE public.classes_seq;

-- Functions in public schema (should not be callable by clients)
CREATE FUNCTION public.dangerous_function() RETURNS void LANGUAGE sql AS $$ SELECT 1; $$;
CREATE FUNCTION public.another_function(p integer) RETURNS integer LANGUAGE sql AS $$ SELECT p; $$;

-- Simulate an approved, caller-guarded application RPC with an explicit grant.
CREATE FUNCTION public.transition_application(
  p_application_id uuid,
  p_target_status text,
  p_reason text,
  p_correlation_id uuid,
  p_document_ids uuid[]
) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END; $$;
GRANT EXECUTE ON FUNCTION public.transition_application(uuid,text,text,uuid,uuid[]) TO authenticated;

-- Schema setup - ensure public schema exists (it does by default)
-- No additional schema creation needed for public

-- Model the over-granted state observed before the corrective migration.
-- Grant ALL on all table-like objects to anon and authenticated.
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- Grant ALL on all sequences to anon and authenticated.
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Grant EXECUTE on all functions in public to anon and authenticated.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;

-- Grant EXECUTE on all functions in private to anon and authenticated (will be revoked).
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO anon, authenticated;

-- Grant schema privileges (CREATE, USAGE) to anon and authenticated.
GRANT CREATE, USAGE ON SCHEMA public TO anon, authenticated;
GRANT CREATE, USAGE ON SCHEMA private TO anon, authenticated;

-- Model existing permissive defaults for tables. The migration must revoke
-- client-role defaults without changing service_role defaults.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO anon, authenticated, service_role;

-- Model existing permissive defaults for sequences.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO anon, authenticated, service_role;

-- Model existing permissive defaults for functions.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

-- Grant to PUBLIC (implicit access) - must also be revoked.
GRANT SELECT ON ALL TABLES IN SCHEMA public TO PUBLIC;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC;
GRANT USAGE ON SCHEMA public TO PUBLIC;

GRANT SELECT ON ALL TABLES IN SCHEMA private TO PUBLIC;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA private TO PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO PUBLIC;
GRANT USAGE ON SCHEMA private TO PUBLIC;

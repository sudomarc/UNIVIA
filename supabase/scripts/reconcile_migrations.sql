-- Migration Reconciliation Script for UNIVIA
-- Purpose: Compare local migration files with Production schema to identify gaps
-- Run with: psql -h <host> -U <user> -d <db> -v ON_ERROR_STOP=1 -f supabase/scripts/reconcile_migrations.sql
-- This is a READ-ONLY script - no DDL operations

\echo '=== UNIVIA Migration Reconciliation Report ==='
\echo 'Generated at:' `SELECT now();`
\echo 'Connected to database:' `SELECT current_database();`
\echo ''

-- 1. Remote migration history
\echo '=== 1. Remote Migration History (supabase_migrations.schema_migrations) ==='
SELECT version, name, inserted_at
FROM supabase_migrations.schema_migrations
ORDER BY version;

\echo ''
\echo '=== 2. Local Migration Files (from filesystem) ==='
-- Note: This requires the migration files to be present
-- The actual comparison is done by verify_migration_history.sh

\echo ''
\echo '=== 3. Tables in public schema ==='
SELECT
  t.table_name,
  obj_description(c.oid) as table_comment
FROM information_schema.tables t
JOIN pg_class c ON c.relname = t.table_name
WHERE t.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name;

\echo ''
\echo '=== 4. Columns for each table ==='
SELECT
  c.table_name,
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.column_default,
  c.ordinal_position
FROM information_schema.columns c
WHERE c.table_schema = 'public'
ORDER BY c.table_name, c.ordinal_position;

\echo ''
\echo '=== 5. Primary Keys ==='
SELECT
  tc.table_name,
  kcu.column_name,
  tc.constraint_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
WHERE tc.constraint_type = 'PRIMARY KEY'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name;

\echo ''
\echo '=== 6. Foreign Keys ==='
SELECT
  tc.table_name,
  kcu.column_name,
  ccu.table_name AS foreign_table_name,
  ccu.column_name AS foreign_column_name,
  tc.constraint_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name;

\echo ''
\echo '=== 7. Indexes ==='
SELECT
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

\echo ''
\echo '=== 8. RLS Policies ==='
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

\echo ''
\echo '=== 9. Functions (including SECURITY DEFINER) ==='
SELECT
  n.nspname as schema,
  p.proname as name,
  pg_get_functiondef(p.oid) as definition,
  p.prosecdef as security_definer,
  p.proconfig as search_path_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

\echo ''
\echo '=== 10. Triggers ==='
SELECT
  event_object_table as table_name,
  trigger_name,
  event_manipulation,
  action_statement,
  action_timing
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

\echo ''
\echo '=== 11. Table Privileges (grants) ==='
SELECT
  grantee,
  table_name,
  privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated', 'service_role')
ORDER BY table_name, grantee, privilege_type;

\echo ''
\echo '=== 12. Default Privileges ==='
SELECT
  defaclobjtype,
  defaclacl,
  defaclnamespace::regnamespace as schema,
  defaclrole::regrole as role
FROM pg_default_acl
WHERE defaclnamespace = 'public'::oid;

\echo ''
\echo '=== 13. Views ==='
SELECT
  table_name as view_name,
  view_definition
FROM information_schema.views
WHERE table_schema = 'public'
ORDER BY table_name;

\echo ''
\echo '=== 14. Storage Buckets (if accessible) ==='
-- Note: Requires storage schema access
SELECT
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
FROM storage.buckets
ORDER BY name;

\echo ''
\echo '=== 15. Auth Configuration (if accessible) ==='
-- Note: Requires auth schema access
SELECT
  name,
  setting
FROM pg_settings
WHERE name LIKE 'auth.%'
ORDER BY name;

\echo ''
\echo '=== RECONCILIATION COMPLETE ==='
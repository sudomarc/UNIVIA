-- Production verification script for issue #309 -- READ ONLY.
--
-- Executes only catalogue queries. It creates no account, no row, no policy and
-- no migration; it reads no personal data and no business row. Run it before
-- (to record the baseline) and after applying the corrective migrations, and
-- compare the two outputs.
--
-- Usage:
--   psql "$PROD_READONLY_URL" -X -v ON_ERROR_STOP=1 \
--     -f docs/verification/production_tenant_isolation_check.sql

\set ON_ERROR_STOP on

\echo '=== 1. Policies still referencing the platform bypass (expected: 0 after the fix)'
select n.nspname as schemaname,
       c.relname  as tablename,
       p.polname  as policyname,
       p.polcmd::text as command,
       left(pg_get_expr(p.polqual, p.polrelid), 200) as using_expr,
       left(coalesce(pg_get_expr(p.polwithcheck, p.polrelid),''), 200) as with_check
from pg_policy p
join pg_class c on c.oid = p.polrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'storage')
  and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
       or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
order by schemaname, tablename, policyname;

\echo '=== 2. Definition of the platform bypass function (expected: select false)'
select pg_get_functiondef('private.is_platform_admin()'::regprocedure) as definition;

\echo '=== 3. EXECUTE grants on the platform bypass (expected: only the owner)'
select p.proname,
       (aclexplode(p.proacl)).grantee::regrole::text as grantee,
       (aclexplode(p.proacl)).privilege_type as privilege
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'private' and p.proname = 'is_platform_admin'
order by grantee;

\echo '=== 4. Policies resolving the tenant through an un-scoped platform role helper (expected: 0 rows)'
select c.relname as tablename, p.polname as policyname,
       left(pg_get_expr(p.polqual, p.polrelid), 200) as using_expr
from pg_policy p
join pg_class c on c.oid = p.polrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'storage')
  and (pg_get_expr(p.polqual, p.polrelid) ilike '%has_app_role%'
    or pg_get_expr(p.polqual, p.polrelid) ilike '%is_operational_user%')
order by tablename, policyname;

\echo '=== 5. The whole-predicate bypass policy (expected: 0 rows)'
select c.relname as tablename, p.polname as policyname
from pg_policy p
join pg_class c on c.oid = p.polrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and p.polname = 'platform admins manage applications';

\echo '=== 6. Row-level security state of the business tables (expected: rls_enabled = true)'
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relrowsecurity desc, c.relname;

\echo '=== 7. Structural privileges still held by authenticated (issue #308)'
select c.relname as table_name,
       string_agg(distinct a.privilege_type, ',' order by a.privilege_type) as structural_privileges
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(c.relacl) a
where n.nspname = 'public' and c.relkind = 'r'
  and a.grantee::regrole::text = 'authenticated'
  and a.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
group by c.relname
order by c.relname;

\echo '=== 8. Views in public and their security property (v_school_settings_resolved must be security_invoker)'
select c.relname as view_name,
       pg_get_userbyid(c.relowner) as owner,
       coalesce((select string_agg(option_name || '=' || option_value, ', ')
                   from pg_options_to_table(c.reloptions)
                  where option_name = 'security_invoker'), 'false') as security_invoker
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
order by c.relname;

\echo '=== 9. Storage policies of the tenant buckets'
select tablename, policyname, cmd,
       left(coalesce(qual, ''), 200) as using_expr,
       left(coalesce(with_check, ''), 200) as with_check
from pg_policies
where schemaname = 'storage'
order by policyname;

\echo '=== 10. Migration history (record before/after)'
\echo '    Requires a Supabase-managed cluster; skipped elsewhere.'
-- The history table only exists on a Supabase-managed cluster. On a plain
-- PostgreSQL mirror the check is skipped instead of aborting the script:
-- \set ON_ERROR_STOP is on, so an unguarded select would fail the whole run
-- and hide the ten preceding checks.
--
-- \if is evaluated by psql, and the guarded query is only sent to the server
-- when the branch is taken, so the missing relation is never parsed.
select (to_regclass('supabase_migrations.schema_migrations') is not null)::text as has_migration_history \gset
\if :has_migration_history
  select version::text, name
  from supabase_migrations.schema_migrations
  order by version desc
  limit 12;
\else
  \echo '    skipped: supabase_migrations.schema_migrations is absent (not a Supabase-managed cluster)'
\endif

\echo '=== END OF VERIFICATION (read only: nothing was written)'
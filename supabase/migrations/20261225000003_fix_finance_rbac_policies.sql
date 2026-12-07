-- UNIVIA — Finance RBAC forward-fix (issue #304), replaces
-- 20261221000000_fix_finance_rbac_policies.sql.
--
-- Why this file exists instead of the 20261221000000 one:
--   * 20261221000000 was used by TWO migrations (this one and
--     remove_platform_dev_bypass_from_tenant_policies). Supabase records one
--     row per version in schema_migrations, so `supabase db push` fails on the
--     duplicate version. This migration takes a unique, last-in-chain version.
--   * student_credit_usages had WITH CHECK limited to the role, so an
--     accountant of school A could write a usage row pointing at a credit or a
--     payment of school B. Both sides are now checked against the caller's school.
--
-- Target rules (DEC-013):
--   accountant : individual financial data of its own school
--   director / admin : school-level configuration only (payment methods,
--                      scholarship grants); no per-student financial rows
--   registrar / teacher / DEV : no finance access, no tenant RLS bypass
--
-- Versioned only. Applying to Production requires a verified backup, an
-- execution and rollback plan, explicit maintainer authorization and human review.

begin;

alter table public.payment_methods enable row level security;
alter table public.installments enable row level security;
alter table public.student_credits enable row level security;
alter table public.student_credit_usages enable row level security;
alter table public.scholarships enable row level security;
alter table public.overdue_alerts enable row level security;

-- Start from a known state: remove every existing policy on the six tables
-- (whatever earlier migrations created), then create the intended set below in
-- the same transaction. Stale permissive policies would otherwise be OR-ed in.
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'payment_methods', 'installments', 'student_credits',
        'student_credit_usages', 'scholarships', 'overdue_alerts'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end
$$;

-- payment_methods: school-level configuration, not student data.
create policy "accountant read payment methods" on public.payment_methods
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

create policy "school admin manage payment methods" on public.payment_methods
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- installments: per-student payment plans, accountant only.
create policy "accountant manage installments" on public.installments
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

-- student_credits: per-student balances, accountant only.
create policy "accountant manage student credits" on public.student_credits
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

-- student_credit_usages: the credit AND the payment must belong to the caller's
-- school and to the same student, on both read and write.
create policy "accountant manage credit usages" on public.student_credit_usages
for all to authenticated
using (
  (select private.current_school_role()) = 'accountant'
  and exists (
    select 1
    from public.student_credits c
    join public.payments p
      on p.school_id = c.school_id
     and p.student_id = c.student_id
    where c.id = student_credit_usages.credit_id
      and p.id = student_credit_usages.payment_id
      and c.school_id = (select private.current_school_id())
  )
)
with check (
  (select private.current_school_role()) = 'accountant'
  and exists (
    select 1
    from public.student_credits c
    join public.payments p
      on p.school_id = c.school_id
     and p.student_id = c.student_id
    where c.id = student_credit_usages.credit_id
      and p.id = student_credit_usages.payment_id
      and c.school_id = (select private.current_school_id())
  )
);

-- scholarships: direction grants, accountant reads to apply them.
create policy "accountant read scholarships" on public.scholarships
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

create policy "school admin manage scholarships" on public.scholarships
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- overdue_alerts: per-student amounts, accountant only.
create policy "accountant manage overdue alerts" on public.overdue_alerts
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

commit;

-- Verification query (read-only, run after applying):
-- select tablename, policyname, cmd
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('payment_methods','installments','student_credits',
--                     'student_credit_usages','scholarships','overdue_alerts')
-- order by tablename, policyname;

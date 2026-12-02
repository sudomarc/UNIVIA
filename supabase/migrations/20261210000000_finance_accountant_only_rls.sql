-- Restrict detailed student finance records and writes to the Accounting role.
-- This migration is versioned only; applying it to Production requires a verified
-- backup, an execution/rollback plan, explicit maintainer authorization and human review.

begin;

drop policy if exists "admin full access payments" on public.payments;
drop policy if exists "operational access payments" on public.payments;
drop policy if exists "school scoped access payments" on public.payments;
drop policy if exists "finance roles read payments" on public.payments;
drop policy if exists "finance roles manage payments" on public.payments;
create policy "finance roles manage payments" on public.payments
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

drop policy if exists "admin full access expenses" on public.expenses;
drop policy if exists "operational access expenses" on public.expenses;
drop policy if exists "school scoped access expenses" on public.expenses;
drop policy if exists "finance roles read expenses" on public.expenses;
drop policy if exists "finance roles manage expenses" on public.expenses;
create policy "finance roles manage expenses" on public.expenses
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

-- Fix finance RBAC policies to enforce accountant-only access to individual financial data.
-- This migration corrects the overly permissive policies from
-- 20261215000000_finance_installments_payment_methods.sql to align with:
-- - accountant: individual financial details (own tenant only)
-- - director: aggregates only (no individual student financial records)
-- - admin: no implicit financial business access
-- - registrar/teacher: no financial access
-- - DEV/Super Admin: no tenant RLS bypass
--
-- Additive correction; this version follows the existing 20261223 migration sequence.
-- Applying to Production requires verified backup, execution/rollback
-- plan, explicit maintainer authorization, and human review.

begin;

-- ============================================================================
-- PAYMENT METHODS
-- School-level payment configuration (not individual student data).
-- Director/admin manage configuration; accountant reads for processing.
-- ============================================================================

drop policy if exists "school staff read payment methods" on public.payment_methods;
drop policy if exists "school staff manage payment methods" on public.payment_methods;

-- Accountants can read payment methods to process payments
create policy "accountant read payment methods" on public.payment_methods
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

-- Director and admin manage payment method configuration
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

-- ============================================================================
-- INSTALLMENTS
-- Per-fee installment plans; linked to individual students via fees.
-- Accountant manages; director/admin see aggregates via API only.
-- ============================================================================

drop policy if exists "school staff read installments" on public.installments;
drop policy if exists "school staff manage installments" on public.installments;

-- Accountant manages installments (linked to individual student payment plans)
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

-- ============================================================================
-- STUDENT CREDITS
-- Per-student credit balances from overpayments.
-- Individual financial data - accountant only.
-- ============================================================================

drop policy if exists "finance roles read student credits" on public.student_credits;
drop policy if exists "finance roles manage student credits" on public.student_credits;

-- Accountant manages student credits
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

-- ============================================================================
-- STUDENT CREDIT USAGES
-- Audit trail of credit applications to payments.
-- Individual financial data - accountant only.
-- ============================================================================

drop policy if exists "finance roles manage credit usages" on public.student_credit_usages;

-- Accountant manages credit usages (inserted during payment processing)
create policy "accountant manage credit usages" on public.student_credit_usages
for all to authenticated
using (
  exists (
    select 1
    from public.student_credits c
    join public.payments p
      on p.id = payment_id
     and p.school_id = c.school_id
     and p.student_id = c.student_id
    where c.id = credit_id
      and c.school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) = 'accountant'
)
with check (
  exists (
    select 1
    from public.student_credits c
    join public.payments p
      on p.id = payment_id
     and p.school_id = c.school_id
     and p.student_id = c.student_id
    where c.id = credit_id
      and c.school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) = 'accountant'
);

-- ============================================================================
-- SCHOLARSHIPS
-- Director/admin grant scholarships; accountant reads for application.
-- Individual student records - accountant read-only, director/admin manage.
-- ============================================================================

drop policy if exists "school staff read scholarships" on public.scholarships;
drop policy if exists "school staff manage scholarships" on public.scholarships;

-- Accountant reads scholarships to apply them during payment processing
create policy "accountant read scholarships" on public.scholarships
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

-- Director and admin manage scholarship grants
create policy "director manage scholarships" on public.scholarships
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'director'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'director'
);

-- ============================================================================
-- OVERDUE ALERTS
-- Per-student overdue payment tracking.
-- Individual financial data - accountant manages; registrar may manage for
-- academic follow-up but not see amounts (handled by API aggregation).
-- ============================================================================

drop policy if exists "school staff read overdue alerts" on public.overdue_alerts;
drop policy if exists "school staff manage overdue alerts" on public.overdue_alerts;

-- Accountant manages overdue alerts (full access to amounts and student details)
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

-- ============================================================================
-- VERIFICATION QUERIES (run after migration to verify policies)
-- ============================================================================
-- SELECT policyname, cmd, roles, qual, with_check
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename IN ('payment_methods', 'installments', 'student_credits',
--                     'student_credit_usages', 'scholarships', 'overdue_alerts')
-- ORDER BY tablename, policyname;
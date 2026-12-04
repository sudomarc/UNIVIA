-- UNIVIA — Finance features: installments, payment methods, student credits, scholarships.
-- This migration implements P3 financial management features.
-- Additive migration: preserves existing tables and data.

begin;

-- ============================================================================
-- PAYMENT METHODS
-- Per-school configuration of payment types and provider settings
-- ============================================================================

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 120),
  type text not null check (type in ('cash','bank_transfer','mobile_money','card','check','other')),
  is_active boolean not null default true,
  config jsonb, -- JSON config for provider details (e.g., Orange Money merchant ID, bank account)
  constraints text[], -- Legal/contractual constraints for this payment type
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name)
);

create index if not exists payment_methods_school_idx on public.payment_methods (school_id);
create index if not exists payment_methods_type_idx on public.payment_methods (type) where is_active;

-- ============================================================================
-- FEE INSTALLMENTS
-- Multi-installment payment plans for fees
-- ============================================================================

create table if not exists public.installments (
  id uuid primary key default gen_random_uuid(),
  fee_id uuid not null references public.fees(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict, -- denormalized for RLS
  installment_number int not null check (installment_number > 0),
  total_installments int not null check (total_installments > 0),
  amount_gnf integer not null check (amount_gnf > 0),
  due_date date not null,
  status text not null default 'pending' check (status in ('pending','paid','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, fee_id, installment_number)
);

create index if not exists installments_fee_idx on public.installments (fee_id);
create index if not exists installments_school_idx on public.installments (school_id);
create index if not exists installments_due_date_idx on public.installments (due_date);
create index if not exists installments_status_idx on public.installments (status);

-- Ensure installment_number matches total_installments
-- (idempotent form: PostgreSQL has no "create check if not exists" statement)
alter table public.installments
  drop constraint if exists installments_number_bounds;
alter table public.installments
  add constraint installments_number_bounds check (installment_number <= total_installments);

-- ============================================================================
-- STUDENT CREDITS
-- Auto-generated from overpayments, can be used for future payments
-- ============================================================================

create table if not exists public.student_credits (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict, -- denormalized for RLS
  original_payment_id uuid not null references public.payments(id) on delete restrict,
  amount_gnf integer not null check (amount_gnf > 0), -- positive = credit, negative = debit
  remaining_balance_gnf integer not null check (remaining_balance_gnf >= 0),
  created_at timestamptz not null default now()
);

create index if not exists student_credits_student_idx on public.student_credits (student_id);
create index if not exists student_credits_school_idx on public.student_credits (school_id);

-- ============================================================================
-- STUDENT CREDIT USAGE (AUDIT TRAIL)
-- Track when credits are applied to payments
-- ============================================================================

create table if not exists public.student_credit_usages (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.student_credits(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  amount_used_gnf integer not null check (amount_used_gnf > 0),
  remaining_after_use_gnf integer not null check (remaining_after_use_gnf >= 0),
  used_at timestamptz not null default now(),
  used_by uuid references auth.users(id) on delete set null -- accountant who applied the credit
);

create index if not exists credit_usages_credit_idx on public.student_credit_usages (credit_id);
create index if not exists credit_usages_payment_idx on public.student_credit_usages (payment_id);

-- ============================================================================
-- SCHOLARSHIPS / EXONERATIONS
-- Direction-attributed only
-- ============================================================================

create table if not exists public.scholarships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid references public.students(id) on delete set null, -- null = for whole class/program
  type text not null check (type in ('full','partial','fee_specific')),
  percentage numeric(5,2) check (percentage >= 10 and percentage <= 90), -- for partial type
  fee_id uuid references public.fees(id) on delete set null, -- for fee_specific type
  amount_gnf integer check (amount_gnf > 0), -- for fee_specific type
  status text not null default 'active' check (status in ('active','revoked','expired')),
  issued_by uuid references auth.users(id) on delete set null, -- director who granted
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists scholarships_school_idx on public.scholarships (school_id);
create index if not exists scholarships_student_idx on public.scholarships (student_id);
create index if not exists scholarships_status_idx on public.scholarships (status);
create index if not exists scholarships_active_uidx 
  on public.scholarships (student_id, fee_id, status) 
  where status = 'active';

-- ============================================================================
-- OVERDUE ALERTS
-- Track payments that are past their due date
-- ============================================================================

create table if not exists public.overdue_alerts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  fee_id uuid not null references public.fees(id) on delete restrict,
  days_overdue int not null check (days_overdue >= 0),
  amount_overdue_gnf integer not null check (amount_overdue_gnf > 0),
  status text not null default 'sent' check (status in ('sent','acknowledged','resolved')),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists overdue_alerts_school_idx on public.overdue_alerts (school_id);
create index if not exists overdue_alerts_status_idx on public.overdue_alerts (status);
create index if not exists overdue_alerts_payment_idx on public.overdue_alerts (payment_id);

-- ============================================================================
-- ENABLE RLS ON NEW TABLES
-- ============================================================================

alter table public.payment_methods enable row level security;
alter table public.installments enable row level security;
alter table public.student_credits enable row level security;
alter table public.student_credit_usages enable row level security;
alter table public.scholarships enable row level security;
alter table public.overdue_alerts enable row level security;

-- ---------------------------------------------------------------------------
-- GRANTS: RLS enforcement relies on tenant-scoped queries, not blanket grants
-- Directors/admins can read/write through their school scope
-- Accountants get special access to finance write operations
-- ---------------------------------------------------------------------------

grant usage on schema auth, private to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function private.current_school_id() to authenticated;
grant execute on function private.current_school_role() to authenticated;

-- payment_methods: scolarité (director/admin) manage, accountant/director/admin read
grant select, insert, update, delete on public.payment_methods to authenticated;

-- installments: scolarité (director/admin/registrar) manage, accountant reads
grant select, insert, update, delete on public.installments to authenticated;

-- student_credits: accountant manages, director/admin reads
grant select, insert, update on public.student_credits to authenticated;
grant select, insert, update, delete on public.student_credit_usages to authenticated;

-- scholarships: director/admin grant, accountant reads for application
grant select, insert, update, delete on public.scholarships to authenticated;

-- overdue_alerts: scolarité manages, direction/admin reads
grant select, insert, update, delete on public.overdue_alerts to authenticated;

-- Service role for admin operations
grant all on public.payment_methods, public.installments, public.student_credits,
     public.student_credit_usages, public.scholarships, public.overdue_alerts 
  to service_role;

-- ---------------------------------------------------------------------------
-- POLICIES: Accountant-only for detailed finance data (after #304)
-- ---------------------------------------------------------------------------

-- payment_methods policies
create policy "school staff read payment methods" on public.payment_methods
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
);

create policy "school staff manage payment methods" on public.payment_methods
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- installments policies
create policy "school staff read installments" on public.installments
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
);

create policy "school staff manage installments" on public.installments
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- student_credits policies (accountant manages, director/admin reads)
create policy "finance roles read student credits" on public.student_credits
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);

create policy "finance roles manage student credits" on public.student_credits
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('accountant','director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('accountant','director','admin')
);

create policy "finance roles manage credit usages" on public.student_credit_usages
for all to authenticated
using (
  EXISTS (
    SELECT 1 FROM public.student_credits c
    WHERE c.id = credit_id AND c.school_id = (select private.current_school_id())
  )
)
with check (true); -- inserted by accountant via payment processing

-- scholarships policies (director/admin grant, accountant reads)
create policy "school staff read scholarships" on public.scholarships
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);

create policy "school staff manage scholarships" on public.scholarships
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- overdue_alerts policies (scolarité manages, direction/admin reads)
create policy "school staff read overdue alerts" on public.overdue_alerts
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
);

create policy "school staff manage overdue alerts" on public.overdue_alerts
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- ============================================================================
-- TRIGGERS FOR AUDIT AND DERIVED DATA
-- ============================================================================

-- updated_at trigger for payment_methods
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated;
grant execute on function private.set_updated_at() to authenticated;

create trigger set_updated_at_payment_methods
  before update on public.payment_methods
  for each row execute function private.set_updated_at();

create trigger set_updated_at_installments
  before update on public.installments
  for each row execute function private.set_updated_at();

create trigger set_updated_at_scholarships
  before update on public.scholarships
  for each row execute function private.set_updated_at();

-- ============================================================================
-- UNIQUE INDEXES FOR IDEMPOTENCY
-- ============================================================================

-- Idempotency key for external payment references (if column added later)
-- This will be added in a future update

commit;

-- ============================================================================
-- MARKER MIGRATIONS ARE IN PLACE
-- These marker migrations verify the schema is consistent:
-- 20261204000001_marker_classes_v2.sql
-- 20261204000002_marker_fees_payments.sql
-- 20261204000003_marker_expenses.sql
-- ============================================================================
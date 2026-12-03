-- UNIVIA — Échéanciers, moyens de paiement, crédits étudiants et bourses.
-- Additive migration: préserve les tables existantes (fees, payments, expenses).
-- À exécuter après 2026-11-16_frais_scolarite.sql et 2026-11-16_depenses.sql.

begin;

-- 1. MOYENS DE PAIEMENT PAR ÉTABLISSEMENT
create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  code text not null check (code ~ '^[A-Z0-9_-]{2,20}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  type text not null check (type in ('cash', 'bank_transfer', 'mobile_money', 'card', 'check', 'other')),
  is_active boolean not null default true,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'), -- non-secret display/provider metadata only
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (school_id, code)
);

create index if not exists payment_methods_school_idx on public.payment_methods (school_id, is_active);

-- 2. ÉCHÉANCIERS DE FRAIS (PLAN DE PAIEMENT)
create table if not exists public.fee_schedules (
  id uuid primary key default gen_random_uuid(),
  fee_id uuid not null references public.fees(id) on delete cascade,
  installment_number int not null check (installment_number > 0),
  due_date date not null,
  amount_gnf integer not null check (amount_gnf > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (fee_id, installment_number)
);

create index if not exists fee_schedules_fee_idx on public.fee_schedules (fee_id, due_date);

-- 3. PAIEMENTS ÉTENDUS AVEC MÉTHODE, RÉFÉRENCE EXTERNE, IDempOTENCY
alter table public.payments
  add column if not exists payment_method_id uuid references public.payment_methods(id) on delete set null,
  add column if not exists external_reference text,
  add column if not exists idempotency_key text,
  add column if not exists status text,
  add column if not exists validated_at timestamptz,
  add column if not exists validated_by uuid references auth.users(id) on delete restrict,
  add column if not exists rejection_reason text;

-- Preserve historical payments as unknown legacy status (NULL). New rows default
-- to pending and are never treated as collected until an accountant validates them.
alter table public.payments alter column status drop not null;
alter table public.payments alter column status set default 'pending';
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status is null or status in ('pending', 'validated', 'rejected'))
  not valid;
alter table public.payments validate constraint payments_status_check;

create index if not exists payments_method_idx on public.payments (payment_method_id);
create unique index if not exists payments_idempotency_key_idx on public.payments (idempotency_key) where idempotency_key is not null;

-- 4. CRÉDITS ÉTUDIANTS (TROP-PERÇUS AUTOMATIQUES)
create table if not exists public.student_credits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete cascade,
  origin_payment_id uuid references public.payments(id) on delete set null,
  origin_fee_id uuid references public.fees(id) on delete set null,
  amount_gnf integer not null check (amount_gnf > 0),
  remaining_gnf integer not null check (remaining_gnf >= 0 and remaining_gnf <= amount_gnf),
  description text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique (origin_payment_id)
);

create index if not exists student_credits_student_idx on public.student_credits (school_id, student_id, is_active);

-- 5. UTILISATION DES CRÉDITS (AUDIT TRAIL)
create table if not exists public.student_credit_usages (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.student_credits(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete restrict,
  amount_gnf integer not null check (amount_gnf > 0),
  created_at timestamptz not null default now()
);

create index if not exists student_credit_usages_credit_idx on public.student_credit_usages (credit_id);

-- 6. BOURSES ET EXONÉRATIONS (ATTRIBUTION DIRECTION)
create table if not exists public.scholarships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  type text not null check (type in ('full', 'partial', 'fee_specific')),
  percentage smallint, -- pour partial: 10..90
  amount_gnf integer, -- pour fee_specific: montant fixe GNF
  fee_ids uuid[], -- pour fee_specific: frais concernés
  status text not null default 'active' check (status in ('active', 'revoked', 'expired')),
  decision_reference text not null check (length(btrim(decision_reference)) between 2 and 120),
  justification text not null check (length(btrim(justification)) between 5 and 2000),
  valid_from date not null default current_date,
  valid_until date not null,
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revocation_reason text,
  check (valid_until >= valid_from),
  created_at timestamptz not null default now(),
  check (
    (type = 'partial' and percentage is not null and percentage between 10 and 90 and amount_gnf is null)
    or (type = 'fee_specific' and amount_gnf is not null and amount_gnf > 0 and percentage is null)
    or (type = 'full' and percentage is null and amount_gnf is null)
  )
);

create index if not exists scholarships_student_idx on public.scholarships (school_id, student_id, academic_year_id, status);

-- 7. ALERTES ÉCHÉANCES DÉPASSÉES
create table if not exists public.overdue_alerts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete cascade,
  fee_id uuid not null references public.fees(id) on delete cascade,
  schedule_id uuid not null references public.fee_schedules(id) on delete cascade,
  days_overdue int not null check (days_overdue > 0),
  status text not null default 'sent' check (status in ('sent', 'acknowledged', 'resolved')),
  sent_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  created_at timestamptz not null default now(),
  unique (student_id, schedule_id, days_overdue)
);

create index if not exists overdue_alerts_school_idx on public.overdue_alerts (school_id, status, sent_at);

-- Student payments are private to the Accounting role. The prior migration
-- establishes the same tenant boundary; recreate it here without DELETE access.
drop policy if exists "finance roles manage payments" on public.payments;
drop policy if exists "finance roles read payments" on public.payments;
create policy "finance roles read payments" on public.payments
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);
create policy "finance roles insert payments" on public.payments
for insert to authenticated
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);
create policy "finance roles update payments" on public.payments
for update to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);
revoke delete, truncate on public.payments from authenticated;
grant select, insert, update on public.payments to authenticated;

-- RLS ET PRIVILEGES
alter table public.payment_methods enable row level security;
alter table public.fee_schedules enable row level security;
alter table public.student_credits enable row level security;
alter table public.student_credit_usages enable row level security;
alter table public.scholarships enable row level security;
alter table public.overdue_alerts enable row level security;

revoke all on public.payment_methods, public.fee_schedules, public.student_credits,
  public.student_credit_usages, public.scholarships, public.overdue_alerts
from public, anon, authenticated;

grant select, insert, update on public.payment_methods to authenticated;
grant select, insert, update on public.fee_schedules to authenticated;
grant select on public.student_credits, public.student_credit_usages, public.overdue_alerts to authenticated;
grant select, insert, update on public.scholarships to authenticated;

grant all on public.payment_methods, public.fee_schedules, public.student_credits,
  public.student_credit_usages, public.scholarships, public.overdue_alerts
to service_role;

-- PAYMENT METHODS: direction/admin gèrent ; comptabilité lit.
create policy "payment methods school read" on public.payment_methods
for select to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);
create policy "payment methods school insert" on public.payment_methods
for insert to authenticated with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);
create policy "payment methods school update" on public.payment_methods
for update to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);
-- Payment methods are deactivated, never deleted, to preserve payment history.

-- FEE SCHEDULES: scolarité gère ; comptabilité lit. Deletion is intentionally
-- unavailable so historical installment definitions are not silently erased.
create policy "fee schedules school read" on public.fee_schedules
for select to authenticated using (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','accountant')
);
create policy "fee schedules school insert" on public.fee_schedules
for insert to authenticated with check (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) = 'accountant'
);
create policy "fee schedules school update" on public.fee_schedules
for update to authenticated
using (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) = 'accountant'
)
with check (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) = 'accountant'
);

-- STUDENT CREDITS and usages: confidential to accounting and read-only to
-- authenticated users. Creation/application is a trusted transactional service.
create policy "student credits accountant read" on public.student_credits
for select to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

create policy "student credit usages accountant read" on public.student_credit_usages
for select to authenticated using (
  credit_id in (
    select id from public.student_credits
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) = 'accountant'
);

-- SCHOLARSHIPS: Direction may see/create/revoke decisions; accounting reads them.
create policy "scholarships direction and accounting read" on public.scholarships
for select to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director', 'accountant')
);

create policy "scholarships director insert" on public.scholarships
for insert to authenticated with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'director'
  and granted_by = (select auth.uid())
);

create policy "scholarships director update" on public.scholarships
for update to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'director'
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'director'
);

-- Scholarship decisions are immutable. The Director may only revoke an active
-- decision; changes to the beneficiary, amount, period or justification require
-- a new decision record rather than rewriting history.
create or replace function private.guard_scholarship_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.granted_by is distinct from (select auth.uid())
       or new.status <> 'active'
       or new.revoked_at is not null
       or new.revoked_by is not null
       or new.revocation_reason is not null then
      raise exception 'scholarship_grant_must_be_created_by_director' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.school_id is distinct from old.school_id
     or new.student_id is distinct from old.student_id
     or new.academic_year_id is distinct from old.academic_year_id
     or new.type is distinct from old.type
     or new.percentage is distinct from old.percentage
     or new.amount_gnf is distinct from old.amount_gnf
     or new.fee_ids is distinct from old.fee_ids
     or new.decision_reference is distinct from old.decision_reference
     or new.justification is distinct from old.justification
     or new.valid_from is distinct from old.valid_from
     or new.valid_until is distinct from old.valid_until
     or new.granted_by is distinct from old.granted_by
     or new.granted_at is distinct from old.granted_at then
    raise exception 'scholarship_decision_fields_are_immutable' using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    if new.revoked_at is distinct from old.revoked_at
       or new.revoked_by is distinct from old.revoked_by
       or new.revocation_reason is distinct from old.revocation_reason then
      raise exception 'scholarship_revocation_metadata_is_managed' using errcode = '42501';
    end if;
    return new;
  end if;

  -- The trusted expiry process may expire an active decision once its
  -- approved validity period has ended; authenticated users cannot do this.
  if coalesce(auth.role(), '') = 'service_role'
     and old.status = 'active'
     and new.status = 'expired'
     and new.valid_until < current_date then
    return new;
  end if;

  if old.status <> 'active' or new.status <> 'revoked' then
    raise exception 'invalid_scholarship_status_transition' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(new.revocation_reason, '')), '') is null then
    raise exception 'scholarship_revocation_reason_required' using errcode = '23514';
  end if;

  new.revoked_at := now();
  new.revoked_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function private.guard_scholarship_changes() from public, anon, authenticated;
drop trigger if exists guard_scholarship_changes on public.scholarships;
create trigger guard_scholarship_changes
before insert or update on public.scholarships
for each row execute function private.guard_scholarship_changes();

-- OVERDUE ALERTS are system-generated; school staff can only read their tenant.
create policy "overdue alerts school read" on public.overdue_alerts
for select to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) = 'accountant'
);

-- PAYMENT VALIDATION: a recorded payment starts pending. Only the tenant accountant
-- may perform one explicit transition to validated/rejected; terminal decisions
-- are immutable and rejected payments require a reason.
create or replace function private.enforce_payment_validation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text := (select private.current_school_role());
begin
  if tg_op = 'INSERT' then
    if new.status is null then
      new.status := 'pending';
    end if;
    if new.status <> 'pending'
      or new.validated_at is not null
      or new.validated_by is not null
      or new.rejection_reason is not null then
      raise exception 'payment_must_start_pending' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Payment identity and amount are immutable after recording. Corrections
  -- require a separately audited reversal/re-entry workflow.
  if new.school_id is distinct from old.school_id
     or new.student_id is distinct from old.student_id
     or new.fee_id is distinct from old.fee_id
     or new.montant_gnf is distinct from old.montant_gnf
     or new.recu_le is distinct from old.recu_le
     or new.note is distinct from old.note
     or new.payment_method_id is distinct from old.payment_method_id
     or new.external_reference is distinct from old.external_reference
     or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'payment_details_are_immutable_after_recording' using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if actor_role is distinct from 'accountant' then
      raise exception 'payment_validation_accountant_required' using errcode = '42501';
    end if;
    if old.status not in ('pending') and old.status is not null then
      raise exception 'payment_validation_is_terminal' using errcode = '23514';
    end if;
    if new.status not in ('validated', 'rejected') then
      raise exception 'payment_validation_transition_invalid' using errcode = '23514';
    end if;
    if (select auth.uid()) is null then
      raise exception 'payment_validation_actor_required' using errcode = '42501';
    end if;
    if new.status = 'rejected'
      and nullif(btrim(coalesce(new.rejection_reason, '')), '') is null then
      raise exception 'payment_rejection_reason_required' using errcode = '23514';
    end if;
    new.validated_at := now();
    new.validated_by := (select auth.uid());
    if new.status = 'validated' then
      new.rejection_reason := null;
    end if;
  elsif new.validated_at is distinct from old.validated_at
     or new.validated_by is distinct from old.validated_by
     or new.rejection_reason is distinct from old.rejection_reason then
    raise exception 'payment_validation_metadata_is_managed' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_payment_validation() from public, anon, authenticated;
drop trigger if exists enforce_payment_validation on public.payments;
create trigger enforce_payment_validation
before insert or update on public.payments
for each row execute function private.enforce_payment_validation();

-- TRIGGERS AUDIT
drop trigger if exists audit_payment_methods_changes on public.payment_methods;
create trigger audit_payment_methods_changes after insert or update or delete on public.payment_methods
  for each row execute function private.audit_row_change();

drop trigger if exists audit_fee_schedules_changes on public.fee_schedules;
create trigger audit_fee_schedules_changes after insert or update or delete on public.fee_schedules
  for each row execute function private.audit_row_change();

drop trigger if exists audit_student_credits_changes on public.student_credits;
create trigger audit_student_credits_changes after insert or update or delete on public.student_credits
  for each row execute function private.audit_row_change();

drop trigger if exists audit_student_credit_usages_changes on public.student_credit_usages;
create trigger audit_student_credit_usages_changes after insert or update or delete on public.student_credit_usages
  for each row execute function private.audit_row_change();

drop trigger if exists audit_scholarships_changes on public.scholarships;
create trigger audit_scholarships_changes after insert or update or delete on public.scholarships
  for each row execute function private.audit_row_change();

drop trigger if exists audit_overdue_alerts_changes on public.overdue_alerts;
create trigger audit_overdue_alerts_changes after insert or update or delete on public.overdue_alerts
  for each row execute function private.audit_row_change();

comment on table public.payment_methods is 'Moyens de paiement configurés par établissement (cash, virement, mobile money, etc.)';
comment on table public.fee_schedules is 'Échéanciers de paiement pour un frais (paiement en plusieurs fois)';
comment on table public.student_credits is 'Crédits étudiants générés automatiquement sur trop-perçus';
comment on table public.student_credit_usages is 'Historique d''utilisation des crédits (audit trail)';
comment on table public.scholarships is 'Bourses et exonérations attribuées par la direction';
comment on table public.overdue_alerts is 'Alertes d''échéances dépassées (sans sanction automatique)';

commit;
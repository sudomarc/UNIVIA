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
  config jsonb not null default '{}'::jsonb, -- ex: { provider: 'orange_money', merchant_id: '...' }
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
  add column if not exists status text not null default 'completed'
    check (status in ('pending', 'completed', 'failed', 'refunded'));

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
  remaining_gnf integer not null check (remaining_gnf >= 0),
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
  granted_by uuid not null, -- director/admin user_id
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revocation_reason text,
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

grant select, insert, update, delete on public.payment_methods, public.fee_schedules,
  public.student_credits, public.student_credit_usages, public.scholarships, public.overdue_alerts
to authenticated;

grant all on public.payment_methods, public.fee_schedules, public.student_credits,
  public.student_credit_usages, public.scholarships, public.overdue_alerts
to service_role;

-- PAYMENT METHODS: direction/admin gèrent, comptabilité lit
create policy "payment methods school access" on public.payment_methods
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- FEE SCHEDULES: scolarité gère (director/admin/registrar), comptabilité lit
create policy "fee schedules school access" on public.fee_schedules
for all to authenticated using (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  fee_id in (select id from public.fees where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- STUDENT CREDITS: comptabilité gère (création auto-trigger), lecture + audit pour direction/admin
create policy "student credits school access" on public.student_credits
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- CREDIT USAGES: lecture comptabilité + audit
create policy "student credit usages school access" on public.student_credit_usages
for select to authenticated using (
  credit_id in (select id from public.student_credits where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','accountant')
) with check (false); -- jamais d'insertion manuelle

-- SCHOLARSHIPS: direction admin (attribution), comptabilité (lecture pour application)
create policy "scholarships school access" on public.scholarships
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- OVERDUE ALERTS: scolarité gère, direction/admin lit
create policy "overdue alerts school access" on public.overdue_alerts
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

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
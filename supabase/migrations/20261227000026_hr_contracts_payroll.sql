-- UNIVIA — RH : contrats, règles de rémunération versionnées, périodes
-- de paie clôturables (#436).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Aucune règle de paie active sans approbation tracée ; la référence
-- deux heures (#350) exige une décision explicite. Période clôturée =
-- snapshot immuable, corrections en opérations append-only.

begin;

create table if not exists public.staff_contracts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  staff_kind text not null default 'academic'
    check (staff_kind in ('academic', 'administrative')),
  function_title text not null
    check (length(btrim(function_title)) between 2 and 160),
  starts_on date not null,
  ends_on date check (ends_on is null or ends_on >= starts_on),
  status text not null default 'draft'
    check (status in ('draft', 'active', 'ended')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_contract_events (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null
    references public.staff_contracts(id) on delete restrict,
  event_type text not null check (event_type in (
    'created', 'activated', 'renewed', 'ended', 'corrected'
  )),
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.pay_rules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  version integer not null check (version >= 1),
  reference_hours numeric(5,2) not null
    check (reference_hours > 0 and reference_hours <= 24),
  rate_gnf bigint not null check (rate_gnf >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  decision_reference text
    check (decision_reference is null
      or length(btrim(decision_reference)) between 3 and 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, version),
  check (status <> 'approved'
    or (approved_by is not null and approved_at is not null)),
  check (status <> 'approved' or reference_hours = 1
    or decision_reference is not null)
);

create table if not exists public.payroll_periods (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  period_month text not null
    check (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'draft'
    check (status in ('draft', 'validated', 'closed')),
  prepared_by uuid references auth.users(id) on delete set null,
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  closed_at timestamptz,
  snapshot jsonb check (snapshot is null or jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, period_month),
  check (status <> 'closed' or (closed_at is not null and snapshot is not null)),
  check (validated_by is null or prepared_by is null
    or validated_by <> prepared_by)
);

create table if not exists public.payroll_corrections (
  id uuid primary key default gen_random_uuid(),
  payroll_period_id uuid not null
    references public.payroll_periods(id) on delete restrict,
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  amount_delta_gnf bigint not null check (amount_delta_gnf <> 0),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists staff_contracts_teacher_idx
  on public.staff_contracts (school_id, teacher_id, status);
create index if not exists staff_contract_events_contract_idx
  on public.staff_contract_events (contract_id, created_at);
create index if not exists pay_rules_school_idx
  on public.pay_rules (school_id, status, version desc);
create index if not exists payroll_corrections_period_idx
  on public.payroll_corrections (payroll_period_id, created_at);

alter table public.staff_contracts enable row level security;
alter table public.staff_contract_events enable row level security;
alter table public.pay_rules enable row level security;
alter table public.payroll_periods enable row level security;
alter table public.payroll_corrections enable row level security;
revoke all on public.staff_contracts, public.staff_contract_events,
  public.pay_rules, public.payroll_periods, public.payroll_corrections
  from anon, authenticated;
grant all on public.staff_contracts, public.pay_rules,
  public.payroll_periods to service_role;
-- Historiques append-only : ni modification ni suppression.
grant select, insert on public.staff_contract_events,
  public.payroll_corrections to service_role;

commit;

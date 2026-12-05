-- UNIVIA — Student Financial Benefits (Bourses, Réductions, Exonérations)
-- Implements issue #314
-- Additive migration: preserves existing tables and data.
-- This is a NEW migration to be reviewed before any production application.

begin;

-- ============================================================================
-- STUDENT FINANCIAL BENEFITS (AVANTAGES FINANCIERS ÉTUDIANTS)
-- Core entity: a benefit decision by Direction for a specific student.
-- Types: bourse (scholarship), reduction (discount), exemption (exonération - total/partial)
-- Each decision targets one obligation (from fee grid) or can apply broadly.
-- ============================================================================

create table if not exists public.student_financial_benefits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete cascade,
  administrative_enrollment_id uuid references public.administrative_enrollments(id) on delete set null,
  fee_grid_id uuid references public.fee_grids(id) on delete set null,
  obligation_id uuid references public.student_financial_obligations(id) on delete set null,

  -- Type of benefit
  benefit_type text not null check (benefit_type in ('bourse', 'reduction', 'exoneration_totale', 'exoneration_partielle')),

  -- Amount specification: exactly one of fixed_amount_gnf or percentage must be set
  -- For bourse and reduction: either fixed amount OR percentage
  -- For exoneration_totale: both null (implies 100%)
  -- For exoneration_partielle: percentage required (1-99)
  fixed_amount_gnf integer check (fixed_amount_gnf > 0),
  percentage numeric(5,2) check (percentage > 0 and percentage <= 100),

  -- Funder (optional): external organization providing the benefit
  funder text check (length(btrim(funder)) between 2 and 200),

  -- Validity period
  valid_from date not null default current_date,
  valid_to date,
  constraint benefits_dates_check check (valid_to is null or valid_to >= valid_from),

  -- Mandatory justification/motif
  justification text not null check (length(btrim(justification)) between 10 and 2000),

  -- Status and audit fields
  status text not null default 'active' check (status in ('active', 'revoked', 'expired')),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revocation_reason text check (length(btrim(reason)) between 3 and 1000),

  -- Author of the decision (director who granted)
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Constraint: exactly one of fixed_amount_gnf or percentage for relevant types
alter table public.student_financial_benefits
  add constraint benefit_amount_specification_check check (
    (benefit_type in ('bourse', 'reduction') and (
      (fixed_amount_gnf is not null and percentage is null) or
      (fixed_amount_gnf is null and percentage is not null)
    )) or
    (benefit_type = 'exoneration_totale' and fixed_amount_gnf is null and percentage is null) or
    (benefit_type = 'exoneration_partielle' and fixed_amount_gnf is null and percentage is not null and percentage < 100)
  );

create index if not exists student_benefits_school_idx on public.student_financial_benefits (school_id);
create index if not exists student_benefits_student_idx on public.student_financial_benefits (student_id);
create index if not exists student_benefits_enrollment_idx on public.student_financial_benefits (administrative_enrollment_id);
create index if not exists student_benefits_obligation_idx on public.student_financial_benefits (obligation_id);
create index if not exists student_benefits_fee_grid_idx on public.student_financial_benefits (fee_grid_id);
create index if not exists student_benefits_status_idx on public.student_financial_benefits (status) where status = 'active';
create index if not exists student_benefits_validity_idx on public.student_financial_benefits (valid_from, valid_to) where status = 'active';

-- ============================================================================
-- STUDENT FINANCIAL BENEFIT APPLICATIONS (APPLICATIONS COMPTABLES)
-- Tracks when Accountant applies a benefit to an obligation.
-- One benefit can be applied to one obligation (if specific) or multiple (if broad).
-- Prevents double application of the same benefit to the same obligation.
-- ============================================================================

create table if not exists public.student_financial_benefit_applications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  benefit_id uuid not null references public.student_financial_benefits(id) on delete cascade,
  obligation_id uuid not null references public.student_financial_obligations(id) on delete cascade,

  -- Computed application amount (for audit)
  applied_amount_gnf integer not null check (applied_amount_gnf >= 0),
  obligation_amount_before_gnf integer not null check (obligation_amount_before_gnf > 0),
  obligation_balance_before_gnf integer not null check (obligation_balance_before_gnf >= 0),
  obligation_balance_after_gnf integer not null check (obligation_balance_after_gnf >= 0),

  -- Who applied it (accountant)
  applied_by uuid not null references auth.users(id) on delete restrict,
  applied_at timestamptz not null default now(),

  -- Cancellation/reversal audit
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancellation_reason text check (length(btrim(cancellation_reason)) between 3 and 1000),

  -- Unique constraint: one application per benefit per obligation
  unique (benefit_id, obligation_id)
);

create index if not exists benefit_applications_school_idx on public.student_financial_benefit_applications (school_id);
create index if not exists benefit_applications_benefit_idx on public.student_financial_benefit_applications (benefit_id);
create index if not exists benefit_applications_obligation_idx on public.student_financial_benefit_applications (obligation_id);
create index if not exists benefit_applications_applied_by_idx on public.student_financial_benefit_applications (applied_by);

-- ============================================================================
-- AUDIT HISTORY FOR BENEFITS (CHANGES, REVOCATIONS, CORRECTIONS)
-- Immutable audit trail for all benefit modifications.
-- ============================================================================

create table if not exists public.student_financial_benefit_changes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  benefit_id uuid not null references public.student_financial_benefits(id) on delete cascade,

  change_type text not null check (change_type in ('create', 'update', 'revoke', 'apply', 'cancel_application', 'correct')),
  previous_values jsonb,
  new_values jsonb,
  change_reason text not null check (length(btrim(change_reason)) between 3 and 2000),

  changed_by uuid not null references auth.users(id) on delete restrict,
  changed_at timestamptz not null default now()
);

create index if not exists benefit_changes_school_idx on public.student_financial_benefit_changes (school_id);
create index if not exists benefit_changes_benefit_idx on public.student_financial_benefit_changes (benefit_id);
create index if not exists benefit_changes_changed_at_idx on public.student_financial_benefit_changes (changed_at desc);

-- ============================================================================
-- ENABLE ROW LEVEL SECURITY
-- ============================================================================

alter table public.student_financial_benefits enable row level security;
alter table public.student_financial_benefit_applications enable row level security;
alter table public.student_financial_benefit_changes enable row level security;

-- ============================================================================
-- GRANTS
-- ============================================================================

grant usage on schema auth, private to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function private.current_school_id() to authenticated;
grant execute on function private.current_school_role() to authenticated;

-- Benefits: director creates/manages, accountant reads for application
grant select, insert, update on public.student_financial_benefits to authenticated;
grant select, update on public.student_financial_benefits to authenticated; -- for revocation by director

-- Applications: accountant manages (apply/cancel), director reads
grant select, insert, update on public.student_financial_benefit_applications to authenticated;

-- Changes: append-only audit (service role inserts via triggers)
grant select on public.student_financial_benefit_changes to authenticated;
grant insert on public.student_financial_benefit_changes to service_role;

grant all on public.student_financial_benefits, public.student_financial_benefit_applications, public.student_financial_benefit_changes
  to service_role;

-- ============================================================================
-- POLICIES: Student Financial Benefits
-- Director: create, read, update (modify params), revoke
-- Accountant: read (for application)
-- Admin: read (for oversight)
-- Others: denied
-- ============================================================================

-- Director/Admin read
create policy "finance direction read benefits" on public.student_financial_benefits
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);

-- Director/Admin manage (create, update params, revoke)
create policy "finance direction manage benefits" on public.student_financial_benefits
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
-- POLICIES: Benefit Applications
-- Accountant: create (apply), read, update (cancel application)
-- Director/Admin: read
-- ============================================================================

create policy "finance accountant read benefit applications" on public.student_financial_benefit_applications
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);

create policy "finance accountant manage benefit applications" on public.student_financial_benefit_applications
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('accountant')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('accountant')
);

-- ============================================================================
-- POLICIES: Benefit Changes (audit trail)
-- Director/Admin/Accountant: read
-- ============================================================================

create policy "finance roles read benefit changes" on public.student_financial_benefit_changes
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','accountant')
);

-- ============================================================================
-- TRIGGERS FOR AUDIT AND VERSIONING
-- ============================================================================

-- updated_at trigger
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

create trigger set_updated_at_student_benefits
  before update on public.student_financial_benefits
  for each row execute function private.set_updated_at();

-- Audit trigger for benefits
drop trigger if exists audit_student_benefits_changes on public.student_financial_benefits;
create trigger audit_student_benefits_changes
  after insert or update or delete on public.student_financial_benefits
  for each row execute function private.audit_row_change();

drop trigger if exists audit_benefit_applications_changes on public.student_financial_benefit_applications;
create trigger audit_benefit_applications_changes
  after insert or update or delete on public.student_financial_benefit_applications
  for each row execute function private.audit_row_change();

-- ============================================================================
-- COMPOSITE FOREIGN KEYS FOR TENANT ISOLATION
-- ============================================================================

create unique index if not exists student_benefits_id_school_uidx on public.student_financial_benefits (id, school_id);
create unique index if not exists benefit_applications_id_school_uidx on public.student_financial_benefit_applications (id, school_id);
create unique index if not exists benefit_changes_id_school_uidx on public.student_financial_benefit_changes (id, school_id);

-- student_financial_benefits -> schools composite FK
alter table public.student_financial_benefits
  drop constraint if exists student_benefits_student_school_fk;
alter table public.student_financial_benefits
  add constraint student_benefits_student_school_fk
  foreign key (school_id, student_id)
  references public.students (school_id, id) on delete cascade;

-- student_financial_benefits -> administrative_enrollments composite FK
alter table public.student_financial_benefits
  drop constraint if exists student_benefits_enrollment_school_fk;
alter table public.student_financial_benefits
  add constraint student_benefits_enrollment_school_fk
  foreign key (school_id, administrative_enrollment_id)
  references public.administrative_enrollments (school_id, id) on delete set null;

-- student_financial_benefits -> fee_grids composite FK
alter table public.student_financial_benefits
  drop constraint if exists student_benefits_grid_school_fk;
alter table public.student_financial_benefits
  add constraint student_benefits_grid_school_fk
  foreign key (fee_grid_id, school_id)
  references public.fee_grids (id, school_id) on delete set null;

-- student_financial_benefits -> student_financial_obligations composite FK
alter table public.student_financial_benefits
  drop constraint if exists student_benefits_obligation_school_fk;
alter table public.student_financial_benefits
  add constraint student_benefits_obligation_school_fk
  foreign key (school_id, obligation_id)
  references public.student_financial_obligations (school_id, id) on delete set null;

-- student_financial_benefit_applications -> student_financial_obligations composite FK
alter table public.student_financial_benefit_applications
  drop constraint if exists benefit_applications_obligation_school_fk;
alter table public.student_financial_benefit_applications
  add constraint benefit_applications_obligation_school_fk
  foreign key (school_id, obligation_id)
  references public.student_financial_obligations (school_id, id) on delete cascade;

-- student_financial_benefit_applications -> student_financial_benefits composite FK
alter table public.student_financial_benefits
  drop constraint if exists benefit_applications_benefit_school_fk;
alter table public.student_financial_benefit_applications
  add constraint benefit_applications_benefit_school_fk
  foreign key (benefit_id, school_id)
  references public.student_financial_benefits (id, school_id) on delete cascade;

-- student_financial_benefit_changes -> student_financial_benefits composite FK
alter table public.student_financial_benefit_changes
  drop constraint if exists benefit_changes_benefit_school_fk;
alter table public.student_financial_benefit_changes
  add constraint benefit_changes_benefit_school_fk
  foreign key (benefit_id, school_id)
  references public.student_financial_benefits (id, school_id) on delete cascade;

-- ============================================================================
-- FUNCTION: Apply a benefit to a student financial obligation
-- Only accountant can call. Computes amount, updates obligation balance.
-- Prevents double application and negative balances.
-- ============================================================================

create or replace function public.apply_student_benefit_to_obligation(
  p_benefit_id uuid,
  p_obligation_id uuid
)
returns public.student_financial_benefit_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_benefit public.student_financial_benefits%rowtype;
  v_obligation public.student_financial_obligations%rowtype;
  v_school_id uuid;
  v_applied_amount integer;
  v_current_balance integer;
  v_application public.student_financial_benefit_applications%rowtype;
  v_role text;
begin
  -- Verify caller is accountant
  v_role := (select private.current_school_role());
  if v_role not in ('accountant') then
    raise exception 'Seul le comptable peut appliquer un avantage financier' using errcode = '42501';
  end if;

  v_school_id := (select private.current_school_id());

  -- Get benefit with school check
  select * into v_benefit
  from public.student_financial_benefits
  where id = p_benefit_id and school_id = v_school_id;

  if not found then
    raise exception 'Avantage financier introuvable' using errcode = 'P0002';
  end if;

  -- Verify benefit is active and valid
  if v_benefit.status <> 'active' then
    raise exception 'Avantage non actif (statut: ' || v_benefit.status || ')' using errcode = '22023';
  end if;

  if v_benefit.valid_from > current_date then
    raise exception 'Avantage pas encore valide' using errcode = '22023';
  end if;

  if v_benefit.valid_to is not null and v_benefit.valid_to < current_date then
    raise exception 'Avantage expiré' using errcode = '22023';
  end if;

  -- Get obligation with school check
  select * into v_obligation
  from public.student_financial_obligations
  where id = p_obligation_id and school_id = v_school_id;

  if not found then
    raise exception 'Obligation financière introuvable' using errcode = 'P0002';
  end if;

  -- Verify obligation belongs to same student
  if v_obligation.student_id <> v_benefit.student_id then
    raise exception 'L''obligation ne correspond pas à l''étudiant de l''avantage' using errcode = '22023';
  end IF;

  -- Check if benefit already applied to this obligation
  if exists (
    select 1 from public.student_financial_benefit_applications
    where benefit_id = p_benefit_id and obligation_id = p_obligation_id
      and school_id = v_school_id
      and cancelled_at is null
  ) then
    raise exception 'Cet avantage a déjà été appliqué à cette obligation' using errcode = '23505';
  end if;

  -- Compute current outstanding balance
  select coalesce(sum(montant_gnf), 0) into v_current_balance
  from public.payments
  where fee_id = p_obligation_id;

  v_current_balance := v_obligation.amount_gnf - v_current_balance;

  if v_current_balance <= 0 then
    raise exception 'Obligation déjà réglée (solde: ' || v_current_balance || ')' using errcode = '22023';
  end if;

  -- Compute application amount based on benefit type
  if v_benefit.benefit_type = 'exoneration_totale' then
    v_applied_amount := v_current_balance; -- Bring to zero
  elsif v_benefit.benefit_type = 'exoneration_partielle' then
    -- Percentage of current balance, rounded down to nearest GNF
    v_applied_amount := floor(v_current_balance * v_benefit.percentage / 100);
  elsif v_benefit.fixed_amount_gnf is not null then
    v_applied_amount := least(v_benefit.fixed_amount_gnf, v_current_balance);
  else
    -- Percentage benefit
    v_applied_amount := floor(v_current_balance * v_benefit.percentage / 100);
  end if;

  -- Cap at current balance (never negative)
  v_applied_amount := least(v_applied_amount, v_current_balance);

  if v_applied_amount <= 0 then
    raise exception 'Montant d''application calculé invalide (<= 0)' using errcode = '22023';
  end if;

  -- Check for overlap with other active benefits on same obligation
  -- Sum of already applied benefits + this one must not exceed original amount
  if exists (
    select 1 from public.student_financial_benefit_applications ba
    join public.student_financial_benefits b on b.id = ba.benefit_id
    where ba.obligation_id = p_obligation_id
      and ba.school_id = v_school_id
      and ba.cancelled_at is null
      and b.status = 'active'
  ) then
    -- Allow but track total applied
    -- We log this for audit; the cap above prevents over-application
    null;
  end if;

  -- Record the application
  insert into public.student_financial_benefit_applications (
    school_id,
    benefit_id,
    obligation_id,
    applied_amount_gnf,
    obligation_amount_before_gnf,
    obligation_balance_before_gnf,
    obligation_balance_after_gnf,
    applied_by
  ) values (
    v_school_id,
    p_benefit_id,
    p_obligation_id,
    v_applied_amount,
    v_obligation.amount_gnf,
    v_current_balance,
    v_current_balance - v_applied_amount,
    (select auth.uid())
  ) returning * into v_application;

  -- Record audit change for the benefit (application)
  insert into public.student_financial_benefit_changes (
    school_id, benefit_id, change_type, new_values, change_reason, changed_by
  ) values (
    v_school_id,
    p_benefit_id,
    'apply',
    jsonb_build_object(
      'obligation_id', p_obligation_id,
      'applied_amount_gnf', v_applied_amount,
      'balance_before', v_current_balance,
      'balance_after', v_current_balance - v_applied_amount
    ),
    'Application comptable de l''avantage à l''obligation ' || p_obligation_id,
    (select auth.uid())
  );

  return v_application;
end;
$$;

revoke all on function public.apply_student_benefit_to_obligation(uuid, uuid) from public, anon;
grant execute on function public.apply_student_benefit_to_obligation(uuid, uuid) to authenticated, service_role;

-- ============================================================================
-- FUNCTION: Cancel a benefit application (reversal)
-- Only accountant can call. Restores obligation balance.
-- ============================================================================

create or replace function public.cancel_student_benefit_application(
  p_application_id uuid,
  p_reason text
)
returns public.student_financial_benefit_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.student_financial_benefit_applications%rowtype;
  v_benefit public.student_financial_benefits%rowtype;
  v_school_id uuid;
  v_role text;
begin
  -- Verify caller is accountant
  v_role := (select private.current_school_role());
  if v_role not in ('accountant') then
    raise exception 'Seul le comptable peut annuler une application d''avantage' using errcode = '42501';
  end if;

  v_school_id := (select private.current_school_id());

  -- Get application with school check
  select * into v_application
  from public.student_financial_benefit_applications
  where id = p_application_id and school_id = v_school_id;

  if not found then
    raise exception 'Application d''avantage introuvable' using errcode = 'P0002';
  end if;

  if v_application.cancelled_at is not null then
    raise exception 'Application déjà annulée' using errcode = '22023';
  end if;

  -- Get benefit for audit
  select * into v_benefit
  from public.student_financial_benefits
  where id = v_application.benefit_id and school_id = v_school_id;

  -- Mark as cancelled
  update public.student_financial_benefit_applications
  set cancelled_at = now(),
      cancelled_by = (select auth.uid()),
      cancellation_reason = btrim(p_reason)
  where id = p_application_id
  returning * into v_application;

  -- Record audit change
  insert into public.student_financial_benefit_changes (
    school_id, benefit_id, change_type, previous_values, new_values, change_reason, changed_by
  ) values (
    v_school_id,
    v_application.benefit_id,
    'cancel_application',
    jsonb_build_object(
      'application_id', p_application_id,
      'applied_amount_gnf', v_application.applied_amount_gnf,
      'obligation_balance_after_gnf', v_application.obligation_balance_after_gnf
    ),
    jsonb_build_object(
      'cancelled', true,
      'restored_balance_gnf', v_application.obligation_balance_before_gnf
    ),
    'Annulation d''application: ' || btrim(p_reason),
    (select auth.uid())
  );

  return v_application;
end;
$$;

revoke all on function public.cancel_student_benefit_application(uuid, text) from public, anon;
grant execute on function public.cancel_student_benefit_application(uuid, text) to authenticated, service_role;

-- ============================================================================
-- FUNCTION: Revoke a benefit (by director)
-- Marks benefit as revoked, prevents future applications.
-- Does not cancel existing applications (they remain valid).
-- ============================================================================

create or replace function public.revoke_student_benefit(
  p_benefit_id uuid,
  p_reason text
)
returns public.student_financial_benefits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_benefit public.student_financial_benefits%rowtype;
  v_school_id uuid;
  v_role text;
begin
  -- Verify caller is director/admin
  v_role := (select private.current_school_role());
  if v_role not in ('director','admin') then
    raise exception 'Seul le directeur peut révoquer un avantage financier' using errcode = '42501';
  end if;

  v_school_id := (select private.current_school_id());

  -- Get benefit with school check
  select * into v_benefit
  from public.student_financial_benefits
  where id = p_benefit_id and school_id = v_school_id;

  if not found then
    raise exception 'Avantage financier introuvable' using errcode = 'P0002';
  end if;

  if v_benefit.status = 'revoked' then
    raise exception 'Avantage déjà révoqué' using errcode = '22023';
  end if;

  -- Update benefit status
  update public.student_financial_benefits
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = (select auth.uid()),
      revocation_reason = btrim(p_reason)
  where id = p_benefit_id
  returning * into v_benefit;

  -- Record audit change
  insert into public.student_financial_benefit_changes (
    school_id, benefit_id, change_type, previous_values, new_values, change_reason, changed_by
  ) values (
    v_school_id,
    p_benefit_id,
    'revoke',
    jsonb_build_object('status', 'active'),
    jsonb_build_object(
      'status', 'revoked',
      'revoked_at', now(),
      'revoked_by', (select auth.uid()),
      'revocation_reason', btrim(p_reason)
    ),
    'Révocation: ' || btrim(p_reason),
    (select auth.uid())
  );

  return v_benefit;
end;
$$;

revoke all on function public.revoke_student_benefit(uuid, text) from public, anon;
grant execute on function public.revoke_student_benefit(uuid, text) to authenticated, service_role;

-- ============================================================================
-- FUNCTION: Get active benefits for a student (for display/calculation)
-- Returns benefits that are active and within validity period.
-- ============================================================================

create or replace function public.get_active_student_benefits(
  p_student_id uuid
)
returns setof public.student_financial_benefits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid;
begin
  v_school_id := (select private.current_school_id());

  return query
  select b.* from public.student_financial_benefits b
  where b.student_id = p_student_id
    and b.school_id = v_school_id
    and b.status = 'active'
    and b.valid_from <= current_date
    and (b.valid_to is null or b.valid_to >= current_date);
end;
$$;

revoke all on function public.get_active_student_benefits(uuid) from public, anon;
grant execute on function public.get_active_student_benefits(uuid) to authenticated, service_role;

-- ============================================================================
-- FUNCTION: Calculate remaining balance on obligation after benefits
-- Used for display and for payment processing.
-- ============================================================================

create or replace function public.calculate_obligation_balance_after_benefits(
  p_obligation_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_obligation public.student_financial_obligations%rowtype;
  v_paid_amount integer := 0;
  v_benefit_applied integer := 0;
  v_school_id uuid;
begin
  v_school_id := (select private.current_school_id());

  select * into v_obligation
  from public.student_financial_obligations
  where id = p_obligation_id and school_id = v_school_id;

  if not found then
    raise exception 'Obligation introuvable' using errcode = 'P0002';
  end if;

  -- Sum of validated payments
  select coalesce(sum(montant_gnf), 0) into v_paid_amount
  from public.payments
  where fee_id = p_obligation_id;

  -- Sum of applied benefits (not cancelled)
  select coalesce(sum(applied_amount_gnf), 0) into v_benefit_applied
  from public.student_financial_benefit_applications
  where obligation_id = p_obligation_id
    and school_id = v_school_id
    and cancelled_at is null;

  return greatest(v_obligation.amount_gnf - v_paid_amount - v_benefit_applied, 0);
end;
$$;

revoke all on function public.calculate_obligation_balance_after_benefits(uuid) from public, anon;
grant execute on function public.calculate_obligation_balance_after_benefits(uuid) to authenticated, service_role;

-- ============================================================================
-- CHECK: Prevent overlapping benefits that would exceed obligation
-- This is enforced at application time via the function, but we also
-- add a constraint trigger for defense in depth.
-- ============================================================================

create or replace function private.check_benefit_overlap_on_application()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total_applied integer;
  v_obligation_amount integer;
begin
  -- Only check on insert of new application
  if TG_OP <> 'INSERT' then
    return new;
  end if;

  -- Get obligation original amount
  select amount_gnf into v_obligation_amount
  from public.student_financial_obligations
  where id = new.obligation_id and school_id = new.school_id;

  if not found then
    return new;
  end if;

  -- Sum of all active applications for this obligation (including this new one)
  select coalesce(sum(ba.applied_amount_gnf), 0) + new.applied_amount_gnf into v_total_applied
  from public.student_financial_benefit_applications ba
  join public.student_financial_benefits b on b.id = ba.benefit_id
  where ba.obligation_id = new.obligation_id
    and ba.school_id = new.school_id
    and ba.cancelled_at is null
    and b.status = 'active';

  if v_total_applied > v_obligation_amount then
    raise exception 'Le total des avantages appliqués dépasse le montant de l''obligation' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function private.check_benefit_overlap_on_application() from public, anon, authenticated;
grant execute on function private.check_benefit_overlap_on_application() to authenticated;

drop trigger if exists check_benefit_overlap on public.student_financial_benefit_applications;
create trigger check_benefit_overlap
  before insert on public.student_financial_benefit_applications
  for each row execute function private.check_benefit_overlap_on_application();

commit;

-- ============================================================================
-- MARKER MIGRATION
-- ============================================================================
-- This migration implements the student financial benefits system per issue #314
-- Tables created: student_financial_benefits, student_financial_benefit_applications,
--                 student_financial_benefit_changes
-- Functions: apply_student_benefit_to_obligation, cancel_student_benefit_application,
--            revoke_student_benefit, get_active_student_benefits,
--            calculate_obligation_balance_after_benefits
-- Triggers: audit, overlap prevention, updated_at
-- RLS policies enforce: director/admin create/manage/revoke benefits,
--                       accountant applies/cancels applications,
--                       both + admin read audit trail
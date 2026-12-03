-- Student identifier lifecycle audit, controlled matricule backfill and QR scan journal.
-- No existing student row is modified by this migration; backfill is an explicit,
-- reversible-by-plan operation executed by an authorized school administrator.
begin;

-- 1. MATRICULE ASSIGNMENT HISTORY -----------------------------------------
create table if not exists public.student_matricule_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null,
  matricule text not null,
  source text not null check (source in ('creation', 'backfill', 'migration')),
  assigned_by uuid,
  assigned_at timestamptz not null default now(),
  unique (school_id, matricule)
);

create unique index if not exists student_matricule_assignments_id_school_uidx
  on public.student_matricule_assignments (id, school_id);
create index if not exists student_matricule_assignments_student_idx
  on public.student_matricule_assignments (school_id, student_id, assigned_at desc);

alter table public.student_matricule_assignments
  drop constraint if exists student_matricule_assignments_student_school_fk;
alter table public.student_matricule_assignments
  add constraint student_matricule_assignments_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

alter table public.student_matricule_assignments enable row level security;
revoke all on public.student_matricule_assignments from public, anon, authenticated;
grant select on public.student_matricule_assignments to authenticated;
grant all on public.student_matricule_assignments to service_role;

drop policy if exists "school matricule history read" on public.student_matricule_assignments;
create policy "school matricule history read" on public.student_matricule_assignments
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- 2. QR SCAN JOURNAL -------------------------------------------------------
create table if not exists public.student_qr_scan_log (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid,
  token_hash text not null check (token_hash ~ '^[0-9a-f]{32}$'),
  outcome text not null check (outcome in ('valid', 'invalid', 'revoked', 'archived', 'wrong_tenant')),
  reason text not null check (length(btrim(reason)) between 2 and 120),
  source text not null default 'api' check (source in ('web', 'pwa', 'mobile', 'api')),
  actor_id uuid,
  actor_role text,
  created_at timestamptz not null default now()
);

create index if not exists student_qr_scan_log_school_idx
  on public.student_qr_scan_log (school_id, created_at desc);
create index if not exists student_qr_scan_log_token_idx
  on public.student_qr_scan_log (school_id, token_hash, created_at desc);

alter table public.student_qr_scan_log enable row level security;
revoke all on public.student_qr_scan_log from public, anon, authenticated;
grant select on public.student_qr_scan_log to authenticated;
grant all on public.student_qr_scan_log to service_role;

drop policy if exists "school qr scan log read" on public.student_qr_scan_log;
create policy "school qr scan log read" on public.student_qr_scan_log
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Scan journal writes go through one controlled entry point. The raw QR token
-- is never stored: only its md5 digest is recorded.
create or replace function private.log_student_qr_scan(
  p_school_id uuid,
  p_token text,
  p_outcome text,
  p_reason text,
  p_source text default 'api',
  p_student_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_role text;
begin
  if p_school_id is null then
    raise exception 'school is required' using errcode = '22023';
  end if;

  if not (select private.is_platform_admin()) then
    if (select private.current_school_id()) is distinct from p_school_id then
      raise exception 'cross-tenant scan logging is forbidden' using errcode = '42501';
    end if;
    v_role := (select private.current_school_role());
    if v_role is null or v_role not in ('director','admin','registrar','teacher') then
      raise exception 'role cannot log QR scans' using errcode = '42501';
    end if;
  end if;

  if p_outcome not in ('valid','invalid','revoked','archived','wrong_tenant') then
    raise exception 'invalid scan outcome' using errcode = '22023';
  end if;

  insert into public.student_qr_scan_log (
    school_id, student_id, token_hash, outcome, reason, source, actor_id, actor_role
  ) values (
    p_school_id,
    p_student_id,
    md5(coalesce(p_token, '')),
    p_outcome,
    left(coalesce(nullif(btrim(p_reason), ''), p_outcome), 120),
    case when p_source in ('web','pwa','mobile','api') then p_source else 'api' end,
    (select auth.uid()),
    v_role
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function private.log_student_qr_scan(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function private.log_student_qr_scan(uuid, text, text, text, text, uuid) to authenticated, service_role;

-- Revoked-token lookup stays behind a security-definer boundary: the history
-- table itself is intentionally not readable by authenticated clients.
create or replace function private.is_student_qr_revoked(
  p_school_id uuid,
  p_token text
)
returns boolean
language plpgsql
security definer
set search_path = ''
stable
as $$
begin
  if p_school_id is null then
    raise exception 'school is required' using errcode = '22023';
  end if;

  if not (select private.is_platform_admin()) then
    if (select private.current_school_id()) is distinct from p_school_id then
      raise exception 'cross-tenant QR lookup is forbidden' using errcode = '42501';
    end if;
  end if;

  return exists (
    select 1
    from public.student_qr_token_history
    where school_id = p_school_id
      and token_hash = md5(coalesce(p_token, ''))
  );
end;
$$;

revoke all on function private.is_student_qr_revoked(uuid, text) from public, anon;
grant execute on function private.is_student_qr_revoked(uuid, text) to authenticated, service_role;

-- 3. MATRICULE ASSIGNMENT AUDIT TRIGGER -----------------------------------
create or replace function private.record_student_matricule_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.student_matricule_assignments (
    school_id, student_id, matricule, source, assigned_by
  ) values (
    new.school_id,
    new.id,
    new.matricule,
    case
      when current_setting('univia.matricule_backfill', true) = 'on' then 'backfill'
      else 'creation'
    end,
    (select auth.uid())
  ) on conflict (school_id, matricule) do nothing;
  return new;
end;
$$;

revoke all on function private.record_student_matricule_assignment() from public, anon, authenticated;

drop trigger if exists students_record_matricule_assignment on public.students;
create trigger students_record_matricule_assignment
after insert on public.students
for each row
when (new.matricule is not null)
execute function private.record_student_matricule_assignment();

-- 4. CONTROLLED BACKFILL ---------------------------------------------------
-- Replace the permanence guard so that a NULL legacy matricule can be assigned
-- exactly once inside an authorized backfill transaction. Any later attempt to
-- change a non-null matricule still fails.
create or replace function private.assign_student_identifiers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number bigint;
begin
  if tg_op = 'INSERT' then
    if new.school_id is null then
      raise exception 'student school_id is required' using errcode = '23502';
    end if;

    if new.matricule is not null then
      raise exception 'student matricule is server-assigned and immutable' using errcode = '22023';
    end if;

    insert into public.student_matricule_counters (school_id, next_value)
    values (new.school_id, 2)
    on conflict (school_id) do update
      set next_value = public.student_matricule_counters.next_value + 1,
          updated_at = now()
    returning next_value - 1 into v_number;

    new.matricule := 'UNV-' || lpad(v_number::text, greatest(6, length(v_number::text)), '0');
    new.code_qr := 'UV-' || upper(replace(gen_random_uuid()::text, '-', ''));
    return new;
  end if;

  if new.matricule is distinct from old.matricule then
    if not (
      old.matricule is null
      and new.matricule is not null
      and current_setting('univia.matricule_backfill', true) = 'on'
    ) then
      raise exception 'student matricule is permanent and cannot be changed' using errcode = '22023';
    end if;
  end if;

  if new.code_qr is distinct from old.code_qr then
    if old.code_qr is not null then
      insert into public.student_qr_token_history (
        school_id, student_id, token_hash, revoked_by, reason
      ) values (
        old.school_id,
        old.id,
        md5(old.code_qr),
        auth.uid(),
        'rotated'
      )
      on conflict (school_id, token_hash) do nothing;
    end if;

    new.code_qr := 'UV-' || upper(replace(gen_random_uuid()::text, '-', ''));
  end if;

  return new;
end;
$$;

revoke all on function private.assign_student_identifiers() from public, anon, authenticated;

-- Backfill legacy matricules without ever reusing a number. The school counter
-- row is locked for the whole transaction, which serializes concurrent
-- assignments with the INSERT trigger. Dry-run returns the count without writing.
create or replace function private.backfill_student_matricules(
  p_school_id uuid,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next bigint;
  v_pending int;
  v_assigned int := 0;
  v_matricule text;
  rec record;
begin
  if p_school_id is null then
    raise exception 'school is required' using errcode = '22023';
  end if;

  if not (select private.is_platform_admin()) then
    if (select private.current_school_id()) is distinct from p_school_id then
      raise exception 'cross-tenant backfill is forbidden' using errcode = '42501';
    end if;
    if (select private.current_school_role()) not in ('director','admin') then
      raise exception 'role cannot backfill matricules' using errcode = '42501';
    end if;
  end if;

  select count(*) into v_pending
  from public.students
  where school_id = p_school_id and matricule is null;

  if p_dry_run then
    return jsonb_build_object('dry_run', true, 'pending', v_pending, 'assigned', 0);
  end if;

  insert into public.student_matricule_counters (school_id, next_value)
  values (p_school_id, 1)
  on conflict (school_id) do nothing;

  select next_value into v_next
  from public.student_matricule_counters
  where school_id = p_school_id
  for update;

  perform set_config('univia.matricule_backfill', 'on', true);

  for rec in
    select id
    from public.students
    where school_id = p_school_id and matricule is null
    order by created_at asc, id asc
    for update
  loop
    v_matricule := 'UNV-' || lpad(v_next::text, greatest(6, length(v_next::text)), '0');
    update public.students set matricule = v_matricule where id = rec.id;
    insert into public.student_matricule_assignments (
      school_id, student_id, matricule, source, assigned_by
    ) values (
      p_school_id, rec.id, v_matricule, 'backfill', (select auth.uid())
    ) on conflict (school_id, matricule) do nothing;
    v_next := v_next + 1;
    v_assigned := v_assigned + 1;
  end loop;

  update public.student_matricule_counters
  set next_value = v_next, updated_at = now()
  where school_id = p_school_id;

  perform set_config('univia.matricule_backfill', 'off', true);

  return jsonb_build_object(
    'dry_run', false,
    'pending', v_pending,
    'assigned', v_assigned,
    'next_value', v_next
  );
end;
$$;

revoke all on function private.backfill_student_matricules(uuid, boolean) from public, anon;
grant execute on function private.backfill_student_matricules(uuid, boolean) to authenticated, service_role;

comment on table public.student_qr_scan_log is
  'Tenant-scoped QR verification journal. Only token digests are stored, never raw QR values.';
comment on table public.student_matricule_assignments is
  'Immutable history of permanent matricule assignments, including controlled backfills.';

commit;

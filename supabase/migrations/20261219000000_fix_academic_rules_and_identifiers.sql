-- UNIVIA — Corrective migration for the configurable academic model.
--
-- Four defects are repaired. Each is proved by
-- `supabase/tests/fixtures/academic_lifecycle_assertions.sql`, which replays
-- rule creation, institutional validation, result calculation, publication and
-- modification on a synthetic schema.
--
-- 1. `public.academic_rules.is_active` could never become true.
--    `20261202130000` deliberately keeps every new rule inactive until a formal
--    institutional validation is recorded (`is_active` requires `rule_source`,
--    `validated_at`, `validated_by`), and it revokes every write privilege on
--    the table from `authenticated`, granting INSERT on the value columns only.
--    No route, RPC or trigger in the repository ever wrote those four columns.
--    Every rule created through `POST /api/schools/[slug]/academic-rules`
--    therefore stayed a draft forever, and `POST /student-results` with
--    `action: "calculate"` deterministically answered
--    `422 regles_academiques_inactives`: the whole results pipeline, and the
--    grade/publication/modification surfaces built on it, were dead code.
--
--    The same migration had also added `academic_period_id`, `effective_from`
--    and `effective_to` without extending the column-level INSERT grant, so the
--    period and effect-window matching in `student-results` could never match a
--    client-created rule either.
--
--    Fix: a `security definer` RPC `private.validate_academic_rule(rule_id,
--    rule_source, correlation_id)` that verifies tenant + role
--    (`director`/`admin`) + completeness, then records the validation itself
--    (actor, timestamp, source) and activates the rule. The INSERT grant is
--    extended to the three new columns so a draft can be scoped to a period.
--
-- 2. A teacher could never enter grades.
--    `authorizeAcademicRequest(request, slug, "academic_read")` ran before the
--    explicit `access.role !== "teacher"` branch, while
--    `ROLE_CAPABILITIES.teacher` holds only `school_read, teacher_workspace`.
--    The 403 was raised before the branch, making teacher grade entry — and the
--    whole teacher surface of the new routes — unreachable.
--    Fixed in the routes (see `src/app/api/schools/[slug]/student-grades/route.ts`),
--    not here.
--
-- 3. `private.backfill_student_matricules` aborted the whole backfill on the
--    first legacy matricule collision, and then corrupted the counter.
--    The loop always started at 1 (or at an existing counter value) without
--    ever reconciling with the matricules already present, so a single legacy
--    `UNV-000001` raised `23505` and rolled back the entire transaction; and
--    when no collision occurred, the counter was left behind the existing
--    range, so the next ordinary INSERT failed.
--    Fix: seed the counter from the highest numeric matricule already present,
--    and skip-and-continue on an unexpected collision instead of aborting.
--
-- 4. The matricule immutability guard did not actually require its marker.
--    `current_setting('univia.matricule_backfill', true)` returns NULL when the
--    GUC is unset, and `if not (null)` is not taken, so a NULL matricule could
--    be set to an arbitrary value in a plain session with no authorization
--    marker at all. The check now tests an explicit default.
--
-- Additive migration: it never edits an already-applied file.

begin;

-- ---------------------------------------------------------------------------
-- 1. Authorised institutional validation of an academic rule
-- ---------------------------------------------------------------------------
-- A draft rule becomes official only through an explicit, attributed
-- institutional validation. The actor and the timestamp are written by the
-- database, never by the client.

create or replace function private.validate_academic_rule(
  p_rule_id uuid,
  p_rule_source text,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.academic_rules%rowtype;
  v_school_id uuid;
  v_role text;
  v_source text := nullif(btrim(coalesce(p_rule_source, '')), '');
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if v_source is null or length(v_source) < 3 or length(v_source) > 120 then
    raise exception 'rule source required' using errcode = '22023';
  end if;

  select * into v_rule
  from public.academic_rules
  where id = p_rule_id
  for update;
  if not found then
    raise exception 'academic rule not found' using errcode = 'P0002';
  end if;

  v_school_id := v_rule.school_id;
  if v_school_id is distinct from (select private.current_school_id()) then
    raise exception 'academic rule outside current school' using errcode = '42501';
  end if;

  v_role := coalesce((select private.current_school_role()), 'unknown');
  if v_role not in ('director', 'admin') then
    raise exception 'academic rule validation requires the institution' using errcode = '42501';
  end if;

  -- An incomplete rule stays a draft: it must never drive an official result.
  if not (
    v_rule.allow_credit_compensation is not null and v_rule.compensation_threshold is not null and
    v_rule.max_compensated_credits is not null and v_rule.allow_makeup_exams is not null and
    v_rule.makeup_grade_cap is not null and v_rule.allow_repeat_year is not null and
    v_rule.max_repeat_count is not null and v_rule.min_credits_to_progress is not null and
    v_rule.require_all_mandatory_ue is not null and v_rule.ue_validation_threshold is not null and
    v_rule.ec_validation_threshold is not null and v_rule.enrollment_deadline_days is not null and
    v_rule.grade_submission_deadline_days is not null
  ) then
    raise exception 'incomplete academic rules cannot be validated' using errcode = '22023';
  end if;

  update public.academic_rules
  set is_active = true,
      rule_source = v_source,
      validated_at = now(),
      validated_by = (select auth.uid()),
      updated_at = now()
  where id = p_rule_id
  returning * into v_rule;

  return jsonb_build_object(
    'rule_id', v_rule.id,
    'school_id', v_rule.school_id,
    'is_active', v_rule.is_active,
    'rule_source', v_rule.rule_source,
    'validated_at', v_rule.validated_at,
    'validated_by', v_rule.validated_by
  );
end;
$$;

revoke all on function private.validate_academic_rule(uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.validate_academic_rule(uuid, text, uuid) to authenticated;

-- PostgREST exposes the public schema; keep the implementation private and
-- expose only this authenticated, tenant-checked entry point to the application.
create or replace function public.validate_academic_rule(
  p_rule_id uuid,
  p_rule_source text,
  p_correlation_id uuid default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.validate_academic_rule(p_rule_id, p_rule_source, p_correlation_id);
$$;

revoke all on function public.validate_academic_rule(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.validate_academic_rule(uuid, text, uuid) to authenticated;

-- A rule may be deactivated back to draft before it has produced any result;
-- the validation metadata is then cleared so the rule cannot look validated.
create or replace function private.deactivate_academic_rule(
  p_rule_id uuid,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.academic_rules%rowtype;
  v_results bigint;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into v_rule
  from public.academic_rules
  where id = p_rule_id
  for update;
  if not found then
    raise exception 'academic rule not found' using errcode = 'P0002';
  end if;

  if v_rule.school_id is distinct from (select private.current_school_id()) then
    raise exception 'academic rule outside current school' using errcode = '42501';
  end if;

  if coalesce((select private.current_school_role()), 'unknown') not in ('director', 'admin') then
    raise exception 'academic rule validation requires the institution' using errcode = '42501';
  end if;

  -- A rule that already produced results cannot silently stop being the
  -- reference: the results stay computed under the rule that produced them.
  select count(*) into v_results
  from public.student_results
  where school_id = v_rule.school_id
    and program_id = v_rule.program_id
    and curriculum_version_id = v_rule.curriculum_version_id
    and academic_year_id = v_rule.academic_year_id
    and (v_rule.academic_period_id is null or academic_period_id = v_rule.academic_period_id);

  if v_results > 0 then
    raise exception 'an academic rule that produced results cannot be deactivated' using errcode = '22023';
  end if;

  update public.academic_rules
  set is_active = false,
      rule_source = null,
      validated_at = null,
      validated_by = null,
      updated_at = now()
  where id = p_rule_id
  returning * into v_rule;

  return jsonb_build_object(
    'rule_id', v_rule.id,
    'is_active', v_rule.is_active
  );
end;
$$;

revoke all on function private.deactivate_academic_rule(uuid, uuid) from public, anon, authenticated;
grant execute on function private.deactivate_academic_rule(uuid, uuid) to authenticated;

-- A draft may now be scoped to a period and an effect window, which the
-- results route reads to select the applicable rule.
grant insert (
  school_id, program_id, curriculum_version_id, academic_year_id,
  academic_period_id, effective_from, effective_to,
  allow_credit_compensation, compensation_threshold, max_compensated_credits,
  allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count,
  min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold,
  ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days
) on public.academic_rules to authenticated;

-- ---------------------------------------------------------------------------
-- 1b. One result per scope: concurrent calculations cannot both insert
-- ---------------------------------------------------------------------------
-- A plain UNIQUE constraint treats NULLs as distinct, so two concurrent
-- `action: "calculate"` requests for a period-less (annual) result both found
-- "no previous result" and both inserted revision 1. `nulls not distinct`
-- makes the constraint apply when the period and the semester are both absent,
-- which is precisely the annual scope the API allows.
do $$
declare
  v_constraint text;
begin
  -- Drop the inline UNIQUE (...) whatever its generated name. Re-running the
  -- migration is a no-op because the constraint is then already absent.
  select conname into v_constraint
  from pg_constraint
  where conrelid = 'public.student_results'::regclass
    and contype = 'u'
    and pg_get_constraintdef(oid) ~ 'administrative_enrollment_id.*revision';
  if v_constraint is not null then
    execute format('alter table public.student_results drop constraint %I', v_constraint);
  end if;
end $$;

-- Existing NULL-scoped duplicates are possible under the old UNIQUE semantics.
-- Never pick or delete an academic record automatically: stop with an explicit
-- diagnostic so an institution can reconcile its history before this index lands.
do $$
begin
  if exists (
    select 1
    from public.student_results
    group by administrative_enrollment_id, academic_year_id,
      academic_period_id, semester_id, revision
    having count(*) > 1
  ) then
    raise exception 'academic_results_scope_revision_duplicates_require_manual_reconciliation'
      using errcode = '23505';
  end if;
end $$;

create unique index if not exists student_results_scope_revision_uidx
  on public.student_results (
    administrative_enrollment_id,
    academic_year_id,
    academic_period_id,
    semester_id,
    revision
  )
  nulls not distinct;

-- ---------------------------------------------------------------------------
-- 2. Implicit DELETE grants are removed from the new tables
-- ---------------------------------------------------------------------------
-- Only SELECT/INSERT/UPDATE policies exist on these tables. A `delete` grant
-- that no policy backs is one future permissive policy away from destroying a
-- published result and the `student_result_changes` audit trail that is
-- `ON DELETE CASCADE` from it.
revoke delete on public.academic_cycles, public.academic_levels,
  public.academic_periods, public.student_groups, public.student_group_memberships,
  public.teaching_assignments, public.student_academic_paths, public.student_progressions,
  public.assessment_components, public.student_assessment_grades, public.student_results
from authenticated;

-- Published results and validated results are never deletable, whoever asks:
-- a result that reaches the institution must keep its history.
create or replace function private.guard_student_result_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status in ('validated', 'published', 'superseded') then
    raise exception 'a validated or published result cannot be deleted' using errcode = '42501';
  end if;
  return old;
end;
$$;

revoke all on function private.guard_student_result_deletion() from public, anon, authenticated;
drop trigger if exists student_results_guard_deletion on public.student_results;
create trigger student_results_guard_deletion
before delete on public.student_results
for each row execute function private.guard_student_result_deletion();

-- ---------------------------------------------------------------------------
-- 3. The matricule backfill reconciles with existing matricules
-- ---------------------------------------------------------------------------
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
  v_max_existing bigint;
  v_pending bigint := 0;
  v_assigned bigint := 0;
  v_skipped bigint := 0;
  v_matricule text;
  v_previous_marker text;
  rec record;
begin
  if p_school_id is null then
    raise exception 'school is required' using errcode = '22023';
  end if;

  if (select private.current_school_id()) is distinct from p_school_id then
    raise exception 'cross-tenant backfill is forbidden' using errcode = '42501';
  end if;
  if coalesce((select private.current_school_role()), 'unknown') not in ('director','admin') then
    raise exception 'role cannot backfill matricules' using errcode = '42501';
  end if;

  -- Reconcile with the matricules already assigned: never restart at 1 when
  -- legacy values occupy the low range, otherwise the first colliding row
  -- aborts the whole backfill and every later INSERT fails on the unique index.
  select max(substring(matricule from '([0-9]+)$')::bigint) into v_max_existing
  from public.students
  where school_id = p_school_id
    and matricule ~ '^UNV-[0-9]+$';

  select next_value into v_next
  from public.student_matricule_counters
  where school_id = p_school_id;

  select count(*) into v_pending
  from public.students
  where school_id = p_school_id and matricule is null;

  if p_dry_run then
    -- A dry run is read-only: do not create or lock the sequence counter.
    v_next := greatest(coalesce(v_next, 1), coalesce(v_max_existing, 0) + 1);
    return jsonb_build_object(
      'dry_run', true,
      'school_id', p_school_id,
      'pending', v_pending,
      'assigned', 0,
      'next_value', v_next
    );
  end if;

  insert into public.student_matricule_counters (school_id, next_value)
  values (p_school_id, 1)
  on conflict (school_id) do nothing;

  select next_value into v_next
  from public.student_matricule_counters
  where school_id = p_school_id
  for update;

  v_next := greatest(v_next, coalesce(v_max_existing, 0) + 1);

  v_previous_marker := current_setting('univia.matricule_backfill', true);
  perform set_config('univia.matricule_backfill', 'on', true);

  for rec in
    select id
    from public.students
    where school_id = p_school_id and matricule is null
    order by created_at asc, id asc
    for update
  loop
    v_matricule := 'UNV-' || lpad(v_next::text, greatest(6, length(v_next::text)), '0');
    begin
      update public.students set matricule = v_matricule where id = rec.id;
      insert into public.student_matricule_assignments (
        school_id, student_id, matricule, source, assigned_by
      ) values (
        p_school_id, rec.id, v_matricule, 'backfill', (select auth.uid())
      ) on conflict (school_id, matricule) do nothing;
      v_assigned := v_assigned + 1;
    exception when unique_violation then
      -- An unexpected collision must not abort the whole backfill.
      v_skipped := v_skipped + 1;
    end;
    v_next := v_next + 1;
  end loop;

  update public.student_matricule_counters
  set next_value = v_next, updated_at = now()
  where school_id = p_school_id;

  perform set_config('univia.matricule_backfill', coalesce(v_previous_marker, 'off'), true);

  return jsonb_build_object(
    'dry_run', false,
    'school_id', p_school_id,
    'pending', v_pending,
    'assigned', v_assigned,
    'skipped', v_skipped,
    'next_value', v_next
  );
end;
$$;

revoke all on function private.backfill_student_matricules(uuid, boolean) from public, anon;
grant execute on function private.backfill_student_matricules(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The matricule immutability guard requires its marker explicitly
-- ---------------------------------------------------------------------------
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
      and coalesce(current_setting('univia.matricule_backfill', true), 'off') = 'on'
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
drop trigger if exists students_assign_identifiers on public.students;
create trigger students_assign_identifiers
before insert or update on public.students
for each row execute function private.assign_student_identifiers();

commit;
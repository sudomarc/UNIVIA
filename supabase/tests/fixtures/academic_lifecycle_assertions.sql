-- Assertions for the academic model corrections.
--
-- Every check is a real behavioural run against PostgreSQL 17 with the
-- migrations and fixtures applied in order.
--
-- Proven here:
--   1. A draft academic rule can be activated by an authenticated director after
--      completeness and source checks; a teacher cannot validate a rule.
--   2. Sequential inserts cannot create two results for one scope, including
--      the NULL-period annual scope. This does not test concurrent API recovery.
--   3. A validated result cannot be deleted.
--   4. The matricule backfill reconciles with legacy `UNV-…` values; dry-run is
--      read-only, and the matricule stays immutable without its marker.

do $$
declare
  rule_id         constant uuid := '59000000-0000-0000-0000-000000000001';
  enrollment_id   constant uuid := '22000000-0000-0000-0000-000000000001';
  component_id    constant uuid := '61000000-0000-0000-0000-000000000001';
  period_id       constant uuid := '60000000-0000-0000-0000-000000000001';
  other_period_id constant uuid := '60000000-0000-0000-0000-000000000002';
  legacy_student  constant uuid := '20000000-0000-0000-0000-000000000001';
  director        constant uuid := '90000000-0000-0000-0000-000000000001';
  teacher         constant uuid := '90000000-0000-0000-0000-000000000002';
  foreign_teacher constant uuid := '90000000-0000-0000-0000-000000000003';
  registrar       constant uuid := '90000000-0000-0000-0000-000000000004';
  legacy_school   constant uuid := '10000000-0000-0000-0000-000000000003';
  legacy_student_d constant uuid := '20000000-0000-0000-0000-000000000008';

  v_result jsonb;
  v_status text;
  v_active bigint;
  v_is_active boolean;
  v_rows bigint;
  v_error text;
  v_constraint_name text;
  v_student public.students%rowtype;
begin
  -- =========================================================================
  -- 1. A draft rule is inactive; only an institutional validation activates it
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', director::text, true);
  perform set_config('univia.current_school_id', '10000000-0000-0000-0000-000000000001', true);
  perform set_config('univia.current_school_role', 'director', true);
  perform set_config('univia.platform_admin', 'off', true);

  select is_active into v_is_active from public.academic_rules where id = rule_id;
  if v_is_active is distinct from false then
    raise exception 'a newly created academic rule must stay a draft (is_active=%)', v_is_active;
  end if;

  -- A teacher may never validate a rule.
  perform set_config('univia.current_school_role', 'teacher', true);
  begin
    perform private.validate_academic_rule(rule_id, 'conseil scientifique', gen_random_uuid());
    raise exception 'REFUSED_TEACHER_VALIDATION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_TEACHER_VALIDATION%' then
      raise exception 'a teacher was able to validate an academic rule';
    end if;
    if v_error not like '%institution%' then
      raise exception 'unexpected error while validating as a teacher: %', v_error;
    end if;
  end;

  -- A director may, with an explicit source.
  perform set_config('univia.current_school_role', 'director', true);
  v_result := private.validate_academic_rule(rule_id, 'conseil scientifique de l etablissement', gen_random_uuid());

  if (v_result ->> 'is_active')::boolean is not true
     or v_result ->> 'rule_source' is null
     or length(v_result ->> 'rule_source') < 3
     or (v_result ->> 'validated_by')::uuid is distinct from director
     or v_result ->> 'validated_at' is null then
    raise exception 'institutional validation must be attributed and timestamped: %', v_result;
  end if;

  -- The RUPC now finds exactly one active rule for this scope: without the fix,
  -- `student-results` answered 422 regles_academiques_inactives forever.
  select count(*) into v_active
  from public.academic_rules
  where school_id = '10000000-0000-0000-0000-000000000001'
    and program_id = '56000000-0000-0000-0000-000000000001'
    and curriculum_version_id = '57000000-0000-0000-0000-000000000001'
    and academic_year_id = '52000000-0000-0000-0000-000000000001'
    and is_active = true;
  if v_active <> 1 then
    raise exception 'expected exactly one active rule for the scope, found %', v_active;
  end if;

  -- A short source is refused: the validation must name its authority.
  begin
    perform private.validate_academic_rule(rule_id, 'ab', gen_random_uuid());
    raise exception 'REFUSED_SHORT_SOURCE' using errcode = 'P0001';
  exception when sqlstate '22023' then
    null;
  end;

  -- =========================================================================
  -- 2. One result per scope — the NULL-period case included
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', registrar::text, true);
  perform set_config('univia.current_school_role', 'registrar', true);

  -- Two concurrent calculations for the same annual scope must not both insert.
  insert into public.student_results (
    school_id, administrative_enrollment_id, student_id, academic_year_id,
    academic_period_id, semester_id, status, average, revision
  ) values (
    '10000000-0000-0000-0000-000000000001', enrollment_id, legacy_student,
    '52000000-0000-0000-0000-000000000001', null, null, 'calculated', 10, 1
  );

  begin
    insert into public.student_results (
      school_id, administrative_enrollment_id, student_id, academic_year_id,
      academic_period_id, semester_id, status, average, revision
    ) values (
      '10000000-0000-0000-0000-000000000001', enrollment_id, legacy_student,
      '52000000-0000-0000-0000-000000000001', null, null, 'calculated', 11, 1
    );
    raise exception 'REFUSED_DUPLICATE_ANNUAL' using errcode = 'P0001';
  exception when unique_violation then
    get stacked diagnostics v_constraint_name = constraint_name;
    if v_constraint_name is distinct from 'student_results_scope_revision_uidx' then
      raise exception 'duplicate annual result failed on unexpected constraint: %', v_constraint_name;
    end if;
  end;

  -- A different period is a different scope and is accepted.
  insert into public.student_results (
    school_id, administrative_enrollment_id, student_id, academic_year_id,
    academic_period_id, semester_id, status, average, revision
  ) values (
    '10000000-0000-0000-0000-000000000001', enrollment_id, legacy_student,
    '52000000-0000-0000-0000-000000000001', period_id, null, 'calculated', 12, 1
  );

  -- The annual scope and the period scope must be counted separately, which is
  -- what the period-aware lookup in the results route now relies on.
  select count(*) into v_rows from public.student_results
  where administrative_enrollment_id = enrollment_id and academic_period_id is null;
  if v_rows <> 1 then
    raise exception 'expected 1 annual result, found %', v_rows;
  end if;
  select count(*) into v_rows from public.student_results
  where administrative_enrollment_id = enrollment_id and academic_period_id = period_id;
  if v_rows <> 1 then
    raise exception 'expected 1 period result, found %', v_rows;
  end if;

  -- =========================================================================
  -- 3. A result that carries a decision weight is never deletable
  -- =========================================================================
  -- Draft (`calculated`) results stay discardable: only a validated, published
  -- or superseded result is protected, so the audit history in
  -- `student_result_changes` (ON DELETE CASCADE) survives.
  update public.student_results
  set status = 'validated'
  where administrative_enrollment_id = enrollment_id and academic_period_id = period_id;

  begin
    delete from public.student_results where status = 'validated';
    raise exception 'REFUSED_DELETE' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_DELETE%' then
      raise exception 'a validated result was deleted';
    end if;
    if v_error not like '%cannot be deleted%' then
      raise exception 'unexpected error deleting a result: %', v_error;
    end if;
  end;

  select count(*) into v_rows from public.student_results where status = 'validated';
  if v_rows <> 1 then
    raise exception 'the validated result disappeared, found %', v_rows;
  end if;

  -- =========================================================================
  -- 4. The matricule backfill reconciles with legacy values
  -- =========================================================================
  -- School C carries legacy matricules UNV-000001 / UNV-000002 plus one pending
  -- row. Before the fix the backfill restarted at 1 and aborted with 23505.
  insert into public.schools (id, slug) values
    (legacy_school, 'school-c')
  on conflict (id) do nothing;

  perform set_config('request.jwt.claim.sub', director::text, true);
  perform set_config('univia.current_school_id', legacy_school::text, true);
  perform set_config('univia.current_school_role', 'director', true);

  -- Legacy rows are seeded with their historical matricule. The INSERT trigger
  -- that makes `matricule` server-assigned makes a pre-existing value otherwise
  -- unrepresentable, so it is disabled for this seed only.
  alter table public.students disable trigger students_assign_identifiers;
  insert into public.students (id, school_id, nom, matricule, code_qr) values
    ('20000000-0000-0000-0000-000000000006', legacy_school, 'Legacy C1', 'UNV-000001', 'QR-C1'),
    ('20000000-0000-0000-0000-000000000007', legacy_school, 'Legacy C2', 'UNV-000002', 'QR-C2'),
    ('20000000-0000-0000-0000-000000000008', legacy_school, 'Legacy C3', null, 'QR-C3');
  alter table public.students enable trigger students_assign_identifiers;

  -- A fresh NULL matricule must not be writable when no backfill marker exists.
  perform set_config('univia.matricule_backfill', 'off', true);
  begin
    update public.students set matricule = 'UNV-999999' where id = legacy_student_d;
    raise exception 'REFUSED_NULL_MATRICULE_WITHOUT_MARKER' using errcode = 'P0001';
  exception when sqlstate '22023' then
    null;
  end;

  -- The dry run must report the pending row and the reconciled next value,
  -- without inserting a counter row as a side effect.
  v_result := private.backfill_student_matricules(legacy_school, true);
  if exists (select 1 from public.student_matricule_counters where school_id = legacy_school) then
    raise exception 'dry run wrote a student matricule counter';
  end if;
  if coalesce((v_result ->> 'pending')::int, -1) <> 1 then
    raise exception 'dry run must report 1 pending row, got %', v_result;
  end if;
  if coalesce((v_result ->> 'next_value')::bigint, 0) < 3 then
    raise exception 'dry run must restart above the highest legacy matricule, got %', v_result;
  end if;

  insert into public.student_matricule_counters (school_id, next_value)
  values (legacy_school, 1)
  on conflict (school_id) do update set next_value = 1;

  v_result := private.backfill_student_matricules(legacy_school, false);
  if coalesce((v_result ->> 'assigned')::int, -1) <> 1 then
    raise exception 'backfill did not assign exactly one matricule, got %', v_result;
  end if;

  select * into v_student from public.students where id = '20000000-0000-0000-0000-000000000008';
  if v_student.matricule is null or v_student.matricule !~ '^UNV-[0-9]{6,}$' then
    raise exception 'the pending row was not assigned a valid matricule: %', v_student.matricule;
  end if;
  if v_student.matricule = 'UNV-000001' or v_student.matricule = 'UNV-000002' then
    raise exception 'the backfill reused an existing legacy matricule: %', v_student.matricule;
  end if;

  -- And a new ordinary INSERT must not collide with anything the backfill left.
  insert into public.students (id, school_id, nom) values
    ('20000000-0000-0000-0000-000000000009', legacy_school, 'New C');
  select matricule into v_student.matricule from public.students where id = '20000000-0000-0000-0000-000000000009';

  -- The matricule stays permanent: no marker, no change.
  begin
    update public.students set matricule = 'UNV-999999' where id = '20000000-0000-0000-0000-000000000008';
    raise exception 'REFUSED_MATRICULE' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_MATRICULE%' then
      raise exception 'matricule is modifiable without the backfill marker';
    end if;
    if v_error not like '%permanent%' then
      raise exception 'unexpected error changing a matricule: %', v_error;
    end if;
  end;

  raise notice 'academic_lifecycle_assertions: OK (rule validated, 2 results, matricule=%)',
    v_student.matricule;
end $$;
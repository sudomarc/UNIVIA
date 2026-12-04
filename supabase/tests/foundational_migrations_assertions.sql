-- Assertions for the corrected LMD and Admissions migrations.
-- All rows use fixed synthetic identifiers inside an ephemeral PostgreSQL 17 database.

do $$
declare
  school_a constant uuid := '11111111-1111-4111-8111-111111111111';
  school_b constant uuid := '22222222-2222-4222-8222-222222222222';
  year_a constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  year_b constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  faculty_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  faculty_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000001';
  department_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  department_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  level_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000003';
  level_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000003';
  program_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000004';
  program_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000004';
  curriculum_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000005';
  student_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000006';
  student_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000006';
  candidate_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000007';
  candidate_b constant uuid := 'bbbbbbbb-0000-4000-8000-000000000007';
  admission_program_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000008';
  application_a constant uuid := 'aaaaaaaa-0000-4000-8000-000000000009';
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'curriculum_versions'
      and column_name = 'school_id' and is_nullable = 'NO'
  ) then
    raise exception 'curriculum_versions_school_id_missing_or_nullable';
  end if;

  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'curriculum_versions_id_school_uidx') then
    raise exception 'curriculum_versions_composite_unique_index_missing';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'curriculum_versions_program_school_fk') then
    raise exception 'curriculum_versions_program_school_fk_missing';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'curriculum_versions_academic_year_school_fk') then
    raise exception 'curriculum_versions_academic_year_school_fk_missing';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'applications_unique_active_uidx'
      and indexdef ilike '% where %'
  ) then
    raise exception 'applications_partial_unique_index_missing';
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'application_documents' and policyname = 'school admins insert application documents' and cmd = 'INSERT') then
    raise exception 'application_documents_school_admin_insert_policy_missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'application_documents' and policyname = 'school admins update application documents' and cmd = 'UPDATE') then
    raise exception 'application_documents_school_admin_update_policy_missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'application_documents' and policyname = 'school admins delete application documents' and cmd = 'DELETE') then
    raise exception 'application_documents_school_admin_delete_policy_missing';
  end if;

  insert into public.schools(id) values (school_a), (school_b);
  insert into public.academic_years(id, school_id, label, start_date, end_date)
  values
    (year_a, school_a, '2026-2027', date '2026-09-01', date '2027-06-30'),
    (year_b, school_b, '2026-2027', date '2026-09-01', date '2027-06-30');

  insert into public.faculties(id, school_id, name, code)
  values
    (faculty_a, school_a, 'Sciences A', 'SCA'),
    (faculty_b, school_b, 'Sciences B', 'SCB');

  insert into public.departments(id, faculty_id, school_id, name, code)
  values
    (department_a, faculty_a, school_a, 'Informatique A', 'INFOA'),
    (department_b, faculty_b, school_b, 'Informatique B', 'INFOB');

  insert into public.lmd_levels(id, school_id, name, code, cycle_order)
  values
    (level_a, school_a, 'Licence', 'L', 1),
    (level_b, school_b, 'Licence', 'L', 1);

  insert into public.programs(id, school_id, department_id, lmd_level_id, name, code, degree_type)
  values
    (program_a, school_a, department_a, level_a, 'Informatique A', 'INFA', 'Licence'),
    (program_b, school_b, department_b, level_b, 'Informatique B', 'INFB', 'Licence');

  insert into public.curriculum_versions(
    id, school_id, program_id, version, academic_year_id, effective_from, total_credits
  ) values (
    curriculum_a, school_a, program_a, '2026-v1', year_a, date '2026-09-01', 180
  );

  insert into public.students(id, school_id) values (student_a, school_a), (student_b, school_b);

  insert into public.administrative_enrollments(
    school_id, student_id, program_id, academic_year_id, curriculum_version_id, enrollment_number
  ) values (
    school_a, student_a, program_a, year_a, curriculum_a, 'SYNTHETIC-ENROLL-001'
  );

  -- An administrative enrollment cannot attach a student from another school.
  begin
    insert into public.administrative_enrollments(
      school_id, student_id, program_id, academic_year_id, curriculum_version_id, enrollment_number
    ) values (
      school_a, student_b, program_a, year_a, curriculum_a, 'SYNTHETIC-ENROLL-CROSS'
    );
    raise exception 'cross_school_student_enrollment_was_accepted';
  exception when foreign_key_violation then
    null;
  end;

  -- A department cannot reference a faculty owned by another school.
  begin
    insert into public.departments(id, faculty_id, school_id, name, code)
    values ('aaaaaaaa-0000-4000-8000-000000000010', faculty_a, school_b, 'Cross tenant', 'CROSS');
    raise exception 'cross_school_department_was_accepted';
  exception when foreign_key_violation then
    null;
  end;

  -- A curriculum version cannot mix a program and academic year from different schools.
  begin
    insert into public.curriculum_versions(
      id, school_id, program_id, version, academic_year_id, effective_from, total_credits
    ) values (
      'aaaaaaaa-0000-4000-8000-000000000011', school_b, program_a, 'cross-v1', year_b, date '2026-09-01', 180
    );
    raise exception 'cross_school_curriculum_was_accepted';
  exception when foreign_key_violation then
    null;
  end;

  insert into public.candidates(id, email, password_hash, full_name)
  values
    (candidate_a, 'candidate-a@example.invalid', 'synthetic-hash', 'Synthetic Candidate'),
    (candidate_b, 'candidate-b@example.invalid', 'synthetic-hash', 'Synthetic Candidate B');

  insert into public.admission_programs(
    id, school_id, program_id, academic_year_id, is_published
  ) values (
    admission_program_a, school_a, program_a, year_a, true
  );

  insert into public.applications(
    id, candidate_id, admission_program_id, school_id, reference
  ) values (
    application_a, candidate_a, admission_program_a, school_a, 'SYNTHETIC-APP-001'
  );

  -- One active application per candidate/program, regardless of active status.
  begin
    insert into public.applications(candidate_id, admission_program_id, school_id, reference, status)
    values (candidate_a, admission_program_a, school_a, 'SYNTHETIC-APP-DUP', 'submitted');
    raise exception 'duplicate_active_application_was_accepted';
  exception when unique_violation then
    null;
  end;

  update public.applications set status = 'rejected' where id = application_a;

  -- A terminal application does not prevent a new active application in a later attempt.
  insert into public.applications(candidate_id, admission_program_id, school_id, reference, status)
  values (candidate_a, admission_program_a, school_a, 'SYNTHETIC-APP-002', 'draft');

  -- The application cannot point to an admission program belonging to another school.
  begin
    insert into public.applications(candidate_id, admission_program_id, school_id, reference)
    values (candidate_b, admission_program_a, school_b, 'SYNTHETIC-APP-CROSS');
    raise exception 'cross_school_application_was_accepted';
  exception when foreign_key_violation then
    null;
  end;

  if not exists (
    select 1 from public.application_events
    where application_id = application_a and event_type = 'rejected'
  ) then
    raise exception 'application_decision_audit_event_missing';
  end if;
end
$$;

select 'foundational migrations assertions passed' as result;

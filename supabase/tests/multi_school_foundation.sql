-- Read-only assertions for the existing Supabase Production project.
-- Run only after confirming that the prerequisite migration is already installed.
-- This file creates no project, account, school or test row and performs no DML.

do $$
declare
  demo_school constant uuid := '22222222-2222-4222-8222-222222222222';
  primary_school constant uuid := '11111111-1111-4111-8111-111111111111';
  actual_count bigint;
begin
  if not exists (
    select 1 from public.schools
    where id = demo_school and slug = 'institut-horizon-conakry' and is_demo
  ) then
    raise exception 'missing_demo_school';
  end if;

  if not exists (
    select 1 from public.schools
    where id = primary_school and slug = 'principal' and not is_demo
  ) then
    raise exception 'missing_primary_school';
  end if;

  select count(*) into actual_count from public.classes where school_id = demo_school;
  if actual_count <> 8 then raise exception 'expected_8_demo_classes_got_%', actual_count; end if;

  select count(*) into actual_count from public.students where school_id = demo_school;
  if actual_count <> 120 then raise exception 'expected_120_demo_students_got_%', actual_count; end if;

  select count(*) into actual_count from public.teachers where school_id = demo_school;
  if actual_count <> 12 then raise exception 'expected_12_demo_teachers_got_%', actual_count; end if;

  select count(*) into actual_count from public.courses where school_id = demo_school;
  if actual_count <> 8 then raise exception 'expected_8_demo_courses_got_%', actual_count; end if;

  select count(*) into actual_count from public.attendance where school_id = demo_school;
  if actual_count <> 120 then raise exception 'expected_120_demo_attendance_rows_got_%', actual_count; end if;

  select count(*) into actual_count from public.fees where school_id = demo_school;
  if actual_count <> 8 then raise exception 'expected_8_demo_fees_got_%', actual_count; end if;

  select count(*) into actual_count from public.payments where school_id = demo_school;
  if actual_count <> 70 then raise exception 'expected_70_demo_payments_got_%', actual_count; end if;

  select count(*) into actual_count from public.expenses where school_id = demo_school;
  if actual_count <> 5 then raise exception 'expected_5_demo_expenses_got_%', actual_count; end if;

  select count(*) into actual_count from public.teacher_activities where school_id = demo_school;
  if actual_count <> 8 then raise exception 'expected_8_demo_teacher_activities_got_%', actual_count; end if;

  select count(*) into actual_count from public.teacher_payrolls where school_id = demo_school;
  if actual_count <> 8 then raise exception 'expected_8_demo_teacher_payrolls_got_%', actual_count; end if;

  if exists (select 1 from public.school_memberships where school_id = demo_school) then
    raise exception 'demo_school_must_not_have_shared_or_seeded_auth_accounts';
  end if;

  if exists (
    select 1 from public.students s
    join public.classes c on c.id = s.classe_id
    where s.school_id = demo_school and c.school_id <> s.school_id
  ) then
    raise exception 'cross_school_student_class_reference';
  end if;

  if exists (
    select 1 from public.attendance a
    join public.students s on s.id = a.student_id
    join public.courses c on c.id = a.course_id
    where a.school_id = demo_school
      and (s.school_id <> a.school_id or c.school_id <> a.school_id)
  ) then
    raise exception 'cross_school_attendance_reference';
  end if;

  if exists (
    select 1
    from (values
      ('classes'::text), ('students'), ('courses'), ('attendance'),
      ('fees'), ('payments'), ('expenses'), ('teachers'),
      ('teacher_activities'), ('teacher_payrolls'), ('audit_logs'),
      ('schools'), ('school_memberships')
    ) as required(table_name)
    join pg_class c on c.relname = required.table_name
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    where c.relrowsecurity is false
  ) then
    raise exception 'rls_not_enabled_on_all_multi_school_tables';
  end if;
end;
$$;

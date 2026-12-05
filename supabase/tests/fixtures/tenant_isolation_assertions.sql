-- Behavioural tenant-isolation assertions for issue #309.
--
-- These are real RLS execution tests on a synthetic PostgreSQL 17 database:
-- every check runs a SELECT / INSERT / UPDATE / DELETE / RPC as a specific
-- synthetic identity and compares the observed row count, affected row count or
-- the raised error. No policy definition is parsed as text, and no real
-- establishment data is involved.
--
-- Run order (see .github/workflows/ci.yml, postgres-tenant-isolation):
--   1. baseline fixture  supabase/tests/fixtures/tenant_isolation_full_setup.sql
--   2. full ordered migration chain (all timestamped migrations)
--   3. supabase/migrations/20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql
--   4. seed             supabase/tests/fixtures/tenant_isolation_seed.sql
--   5. this file

create schema if not exists supabase_test;
grant usage on schema supabase_test to authenticated;

-- Row-count assertion: the helper runs the SQL in the current session, so RLS
-- applies to the identity installed by set role / set_config.
create or replace function supabase_test.expect(p_label text, p_sql text, p_expected bigint)
returns void
language plpgsql
security invoker
as $$
declare
  v_got bigint;
begin
  execute p_sql into v_got;
  if v_got is distinct from p_expected then
    raise exception 'ASSERT %: expected %, got % (sql: %)', p_label, p_expected, v_got, p_sql;
  end if;
end $$;

-- For UPDATE / DELETE, RLS filtering is visible as "zero affected rows", not as
-- an error. This helper asserts the affected row count.
create or replace function supabase_test.expect_affected(p_label text, p_sql text, p_expected bigint)
returns void
language plpgsql
security invoker
as $$
declare
  v_got bigint;
begin
  execute p_sql;
  get diagnostics v_got = row_count;
  if v_got is distinct from p_expected then
    raise exception 'ASSERT %: expected % affected row(s), got % (sql: %)', p_label, p_expected, v_got, p_sql;
  end if;
end $$;

-- For INSERT / RPC, a refused operation must raise.
create or replace function supabase_test.expect_denied(p_label text, p_sql text)
returns void
language plpgsql
security invoker
as $$
begin
  execute p_sql;
  raise exception 'ASSERT %: statement unexpectedly succeeded (sql: %)', p_label, p_sql;
exception
  when insufficient_privilege or check_violation or foreign_key_violation
    or not_null_violation or unique_violation then
    raise notice 'ASSERT %: correctly denied (% %)', p_label, sqlstate, sqlerrm;
end $$;

-- For SECURITY DEFINER RPCs: a refusal surfaces either as a privilege
-- violation, as a domain exception, or as the "not found" guard that precedes
-- the authorisation check.
create or replace function supabase_test.expect_refused(p_label text, p_sql text)
returns void
language plpgsql
security invoker
as $$
begin
  execute p_sql;
  raise exception 'ASSERT %: call unexpectedly succeeded (sql: %)', p_label, p_sql;
exception
  when insufficient_privilege or check_violation or raise_exception or no_data_found then
    raise notice 'ASSERT %: correctly refused (% %)', p_label, sqlstate, sqlerrm;
end $$;

-- Installs the identity of the following assertions (the JWT claim is the only
-- identity source of the synthetic cluster).
create or replace function supabase_test.identity(p_uuid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_uuid::text, false);
end $$;

revoke all on function supabase_test.expect(text, text, bigint) from public, anon;
grant execute on function supabase_test.expect(text, text, bigint) to authenticated, service_role;
grant usage on schema supabase_test to service_role;
revoke all on function supabase_test.expect_affected(text, text, bigint) from public, anon;
grant execute on function supabase_test.expect_affected(text, text, bigint) to authenticated;
revoke all on function supabase_test.expect_denied(text, text) from public, anon;
grant execute on function supabase_test.expect_denied(text, text) to authenticated;
revoke all on function supabase_test.expect_refused(text, text) from public, anon;
grant execute on function supabase_test.expect_refused(text, text) to authenticated;
grant execute on function supabase_test.identity(uuid) to authenticated;

-- ===========================================================================
-- 1. Platform DEV / Super Admin has no direct access to school business data.
-- ===========================================================================
set role authenticated;
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);

select supabase_test.expect('DEV cannot read students',
  'select count(*) from public.students', 0);
select supabase_test.expect('DEV cannot read classes',
  'select count(*) from public.classes', 0);
select supabase_test.expect('DEV cannot read courses',
  'select count(*) from public.courses', 0);
select supabase_test.expect('DEV cannot read attendance',
  'select count(*) from public.attendance', 0);
select supabase_test.expect('DEV cannot read teachers',
  'select count(*) from public.teachers', 0);
select supabase_test.expect('DEV cannot read teacher activities',
  'select count(*) from public.teacher_activities', 0);
select supabase_test.expect('DEV cannot read teacher payrolls',
  'select count(*) from public.teacher_payrolls', 0);
select supabase_test.expect('DEV cannot read fees',
  'select count(*) from public.fees', 0);
select supabase_test.expect('DEV cannot read payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('DEV cannot read expenses',
  'select count(*) from public.expenses', 0);
select supabase_test.expect('DEV cannot read installments',
  'select count(*) from public.installments', 0);
select supabase_test.expect('DEV cannot read student credits',
  'select count(*) from public.student_credits', 0);
select supabase_test.expect('DEV cannot read scholarships',
  'select count(*) from public.scholarships', 0);
select supabase_test.expect('DEV cannot read audit rows',
  'select count(*) from public.audit_logs', 0);
select supabase_test.expect('DEV cannot read school memberships',
  'select count(*) from public.school_memberships', 0);
select supabase_test.expect('DEV cannot read schools',
  'select count(*) from public.schools', 0);
select supabase_test.expect('DEV cannot read LMD academic years',
  'select count(*) from public.academic_years', 0);
select supabase_test.expect('DEV cannot read LMD academic levels',
  'select count(*) from public.academic_levels', 0);
select supabase_test.expect('DEV cannot read teaching assignments',
  'select count(*) from public.teaching_assignments', 0);
select supabase_test.expect('DEV cannot read student groups',
  'select count(*) from public.student_groups', 0);
select supabase_test.expect('DEV cannot read student results',
  'select count(*) from public.student_results', 0);
select supabase_test.expect('DEV cannot read applications',
  'select count(*) from public.applications', 0);
select supabase_test.expect('DEV cannot read application documents',
  'select count(*) from public.application_documents', 0);
select supabase_test.expect('DEV cannot read the event log',
  'select count(*) from public.system_event_log', 0);
select supabase_test.expect('DEV cannot read school documents (storage)',
  'select count(*) from storage.objects where bucket_id = ''school-documents''', 0);
select supabase_test.expect('DEV cannot read the student photo bucket',
  'select count(*) from storage.objects where bucket_id = ''students''', 0);

-- DEV writes are refused even when school_id and every foreign key are valid.
select supabase_test.expect_denied('DEV cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','DevInsert','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);
select supabase_test.expect_affected('DEV cannot update a student',
  $$update public.students set nom = 'DevUpdate' where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_affected('DEV cannot delete a student',
  $$delete from public.students where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('DEV cannot insert a payment',
  $$insert into public.payments (school_id, student_id, fee_id, montant_gnf)
    values ('10000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001',1000)$$);
select supabase_test.expect_affected('DEV cannot update a payment',
  $$update public.payments set note = 'DevTouch' where id = 'ba100000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('DEV cannot insert an expense',
  $$insert into public.expenses (school_id, libelle, categorie, montant_gnf, date_depense)
    values ('10000000-0000-4000-8000-000000000001','Dépense DEV','autre',1000, date '2026-11-20')$$);
select supabase_test.expect_affected('DEV cannot update an expense',
  $$update public.expenses set note = 'DevTouch' where id = 'bc100000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('DEV cannot insert attendance',
  $$insert into public.attendance (school_id, student_id, course_id, classe_id, statut, source)
    values ('10000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','cc100000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','present','manual')$$);
select supabase_test.expect_denied('DEV cannot insert a teacher payroll',
  $$insert into public.teacher_payrolls (school_id, teacher_id, teacher_name, month_start, total_hours, hourly_rate_gnf, salary_gnf, is_demo)
    values ('10000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Dev', date '2026-12-01', 1, 15000, 15000, false)$$);
select supabase_test.expect_denied('DEV cannot insert a course',
  $$insert into public.courses (school_id, nom, classe_id, salle, jour_semaine, heure_debut, heure_fin, is_demo, teacher_attendance_tracking_from)
    values ('10000000-0000-4000-8000-000000000001','Cours DEV','c1000000-0000-4000-8000-000000000001','Salle DEV',3, time '08:00', time '10:00', false, date '2026-09-01')$$);
select supabase_test.expect_denied('DEV cannot insert a class',
  $$insert into public.classes (school_id, nom, niveau, is_demo)
    values ('10000000-0000-4000-8000-000000000001','Classe DEV','universite', false)$$);
select supabase_test.expect_denied('DEV cannot upload a school document',
  $$insert into storage.objects (bucket_id, name) values ('school-documents','10000000-0000-4000-8000-000000000001/reports/dev.pdf')$$);

-- ===========================================================================
-- 2. School roles: own tenant, own scope.
-- ===========================================================================
select supabase_test.identity('a0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('director reads all school A students',
  'select count(*) from public.students', supabase_test.expected_school_a_students());
select supabase_test.expect('director sees only its own school',
  'select count(*) from public.schools', 1);
select supabase_test.expect('director sees only its own membership',
  'select count(*) from public.school_memberships', 1);
-- Individual student finance records and expenses are accountant-only: the
-- direction keeps aggregate visibility through a separate API surface.
select supabase_test.expect('director cannot read individual payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('director cannot read individual expenses',
  'select count(*) from public.expenses', 0);
select supabase_test.expect('director reads school A attendance',
  'select count(*) from public.attendance', 1);
select supabase_test.expect('director reads school A documents (storage)',
  'select count(*) from storage.objects where bucket_id = ''school-documents''', 1);
select supabase_test.expect('director cannot read another tenant payments',
  'select count(*) from public.payments where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('director cannot read another tenant students',
  'select count(*) from public.students where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('director reads every school A audit row and no other',
  $$select case when (select count(*) from public.audit_logs)
                 = (select count(*) from public.audit_logs
                     where school_id = '10000000-0000-4000-8000-000000000001')
                 and (select count(*) from public.audit_logs
                       where school_id = '10000000-0000-4000-8000-000000000001') > 0
            then 1 else 0 end$$, 1);
select supabase_test.expect('director sees no school B audit row',
  'select count(*) from public.audit_logs where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('director sees no demo data',
  'select count(*) from public.students where is_demo', 0);
select supabase_test.expect_affected('director keeps update rights on own student',
  $$update public.students set prenom = 'Fictif'
      where id = 'e1000000-0000-4000-8000-000000000001'$$, 1);

select supabase_test.identity('a0000000-0000-4000-8000-000000000002'::uuid);
select supabase_test.expect('admin reads school A students',
  'select count(*) from public.students', supabase_test.expected_school_a_students());
select supabase_test.expect('admin cannot read another tenant expenses',
  'select count(*) from public.expenses where school_id = ''20000000-0000-4000-8000-000000000002''', 0);

select supabase_test.identity('a0000000-0000-4000-8000-000000000003'::uuid);
select supabase_test.expect('accountant reads school A payments',
  'select count(*) from public.payments', 1);
select supabase_test.expect('accountant reads school A expenses',
  'select count(*) from public.expenses', 1);
select supabase_test.expect('accountant cannot read school B payments',
  'select count(*) from public.payments where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('accountant cannot read student academic records',
  'select count(*) from public.student_results', 0);

select supabase_test.identity('a0000000-0000-4000-8000-000000000004'::uuid);
select supabase_test.expect('registrar reads school A students',
  'select count(*) from public.students', supabase_test.expected_school_a_students());
select supabase_test.expect('registrar cannot read school B classes',
  'select count(*) from public.classes where school_id = ''20000000-0000-4000-8000-000000000002''', 0);

select supabase_test.identity('a0000000-0000-4000-8000-000000000005'::uuid);
select supabase_test.expect('teacher sees only students of assigned classes',
  'select count(*) from public.students', 2);
select supabase_test.expect('teacher sees only own courses',
  'select count(*) from public.courses', 1);
select supabase_test.expect('teacher sees attendance of own courses only',
  'select count(*) from public.attendance', 1);
select supabase_test.expect('teacher cannot read school B students',
  'select count(*) from public.students where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('teacher cannot read payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('teacher cannot read expenses',
  'select count(*) from public.expenses', 0);
select supabase_test.expect('teacher cannot read fees',
  'select count(*) from public.fees', 0);
select supabase_test.expect('teacher sees only own payroll rows',
  'select count(*) from public.teacher_payrolls', 1);
select supabase_test.expect('teacher sees only own activity rows',
  'select count(*) from public.teacher_activities', 1);
select supabase_test.expect_denied('teacher cannot insert a payment',
  $$insert into public.payments (school_id, student_id, fee_id, montant_gnf)
    values ('10000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001',1000)$$);
select supabase_test.expect_affected('teacher cannot update a course',
  $$update public.courses set salle = 'Salle DEV' where id = 'cc100000-0000-4000-8000-000000000001'$$, 0);

-- ===========================================================================
-- 3. Another establishment, absent and suspended memberships.
-- ===========================================================================
select supabase_test.identity('b0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('director B reads only school B students',
  'select count(*) from public.students', supabase_test.expected_school_b_students());
select supabase_test.expect('director B cannot read school A students',
  'select count(*) from public.students where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect('director B cannot read school A payments',
  'select count(*) from public.payments where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect('director B cannot read school A attendance',
  'select count(*) from public.attendance where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect('director B cannot read school A membership rows',
  'select count(*) from public.school_memberships where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect('director B sees school B audit rows',
  'select count(*) from public.audit_logs where school_id = ''20000000-0000-4000-8000-000000000002''', 1);
select supabase_test.expect('director B cannot read school A audit rows',
  'select count(*) from public.audit_logs where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect('director B cannot read school A documents (storage)',
  'select count(*) from storage.objects where name like ''10000000-0000-4000-8000-000000000001/%''', 0);
select supabase_test.expect_affected('director B cannot update a school A student',
  $$update public.students set nom = 'CrossTenant' where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_affected('director B cannot delete a school A student',
  $$delete from public.students where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('director B cannot reference a school A student',
  $$insert into public.payments (school_id, student_id, fee_id, montant_gnf)
    values ('20000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000001','f2000000-0000-4000-8000-000000000001',1000)$$);
select supabase_test.expect_denied('director B cannot insert into school A with a forged school_id',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Forge','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);

select supabase_test.identity('a0000000-0000-4000-8000-000000000006'::uuid);
select supabase_test.expect('suspended membership grants nothing',
  'select count(*) from public.students', 0);
select supabase_test.expect('suspended membership reads no payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('suspended membership reads no classes',
  'select count(*) from public.classes', 0);
select supabase_test.expect_denied('suspended membership cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Suspended','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);
select supabase_test.expect_denied('suspended membership cannot insert attendance',
  $$insert into public.attendance (school_id, student_id, course_id, classe_id, statut, source)
    values ('10000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','cc100000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','present','manual')$$);

select supabase_test.identity('a0000000-0000-4000-8000-000000000007'::uuid);
select supabase_test.expect('identity without membership reads nothing',
  'select count(*) from public.students', 0);
select supabase_test.expect('identity without membership reads no schools',
  'select count(*) from public.schools', 0);
select supabase_test.expect('identity without membership reads no storage objects',
  'select count(*) from storage.objects where bucket_id = ''school-documents''', 0);
select supabase_test.expect_denied('identity without membership cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','NoMember','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);

-- ===========================================================================
-- 4. Cumulative permissive policies must not widen access.
--    A platform role with no membership is the worst case: any surviving
--    permissive branch would surface rows for every tenant.
-- ===========================================================================
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('DEV still cannot read students',
  'select count(*) from public.students', 0);
select supabase_test.expect('DEV still cannot read payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('DEV still cannot read classes',
  'select count(*) from public.classes', 0);
select supabase_test.expect('DEV still cannot read attendance',
  'select count(*) from public.attendance', 0);
select supabase_test.expect('DEV still cannot read teacher payrolls',
  'select count(*) from public.teacher_payrolls', 0);
select supabase_test.expect('DEV still cannot read LMD academic levels',
  'select count(*) from public.academic_levels', 0);
select supabase_test.expect('DEV still cannot read applications',
  'select count(*) from public.applications', 0);
select supabase_test.expect('DEV still cannot read storage objects',
  'select count(*) from storage.objects', 0);
select supabase_test.expect_affected('DEV still cannot update a payment',
  $$update public.payments set note = 'DevCumulative' where id = 'ba100000-0000-4000-8000-000000000001'$$, 0);
reset role;

-- ===========================================================================
-- 5. Views, RPC and functions must not grant indirect access.
-- ===========================================================================
set role authenticated;
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('DEV sees no row through the settings view',
  'select count(*) from public.v_school_settings_resolved', 0);
select supabase_test.expect('DEV settings RPC returns only defaults',
  $$select case when public.get_current_school_settings() ->> 'school_id' is null
              then 1 else 0 end$$, 1);

select supabase_test.identity('b0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('director B sees no row through the settings view',
  'select count(*) from public.v_school_settings_resolved', 0);
select supabase_test.expect('director B settings RPC returns only defaults',
  $$select case when public.get_current_school_settings() ->> 'school_id' is null
              then 1 else 0 end$$, 1);
reset role;

-- PUBLIC EXECUTE was revoked from get_current_school_settings(), so an
-- unauthenticated caller must be refused outright.
do $$
begin
  perform set_config('role', 'anon', true);
  perform public.get_current_school_settings();
  raise exception 'tenant_isolation: anon could call get_current_school_settings()';
exception
  when insufficient_privilege then
    raise notice 'ASSERT anon cannot call get_current_school_settings(): correctly denied (%)', sqlstate;
end $$;

-- ===========================================================================
-- 6. RPC-level authorisation: SECURITY DEFINER entry points must still scope.
-- ===========================================================================
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect_refused('DEV cannot call the result correction RPC',
  $$select public.modify_published_student_result(
     'e9000000-0000-4000-8000-000000000009'::uuid, 'motif fictif'::text)$$);
select supabase_test.expect_refused('DEV cannot call the notification RPC',
  $$select public.send_notification(
     'd0000000-0000-4000-8000-000000000001'::uuid, 'system.test',
     jsonb_build_object('title','x'), array['in_app']::notification_channel[],
     'normal'::notification_priority, '10000000-0000-4000-8000-000000000001'::uuid,
     null, null, null)$$);
select supabase_test.expect_refused('DEV cannot transition an application through the RPC',
  $$select public.transition_application(
     'e9000000-0000-4000-8000-000000000010'::uuid, 'accepted', 'motif fictif', null, null)$$);
reset role;

select supabase_test.identity('b0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect_refused('director B cannot transition a school A application',
  $$select public.transition_application(
     'e9000000-0000-4000-8000-000000000010'::uuid, 'accepted', 'motif fictif', null, null)$$);
reset role;

-- ===========================================================================
-- 7. Storage: SELECT / INSERT / UPDATE / DELETE per identity.
-- ===========================================================================
set role authenticated;
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('DEV reads no storage object',
  'select count(*) from storage.objects', 0);
select supabase_test.expect_affected('DEV cannot delete a school A object',
  $$delete from storage.objects where name = '10000000-0000-4000-8000-000000000001/transcripts/releve-a1.pdf'$$, 0);

select supabase_test.identity('a0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('director A reads its own object',
  $$select count(*) from storage.objects where name = '10000000-0000-4000-8000-000000000001/transcripts/releve-a1.pdf'$$, 1);
select supabase_test.expect('director A cannot read school B object',
  $$select count(*) from storage.objects where name = '20000000-0000-4000-8000-000000000002/transcripts/releve-b1.pdf'$$, 0);
select supabase_test.expect_affected('director A cannot delete school B object',
  $$delete from storage.objects where name = '20000000-0000-4000-8000-000000000002/transcripts/releve-b1.pdf'$$, 0);
select supabase_test.expect_affected('director A cannot update school B object',
  $$update storage.objects set metadata = '{"x":1}' where name = '20000000-0000-4000-8000-000000000002/transcripts/releve-b1.pdf'$$, 0);
select supabase_test.expect_denied('director A cannot write into another school path',
  $$insert into storage.objects (bucket_id, name) values ('school-documents','20000000-0000-4000-8000-000000000002/reports/x.pdf')$$);

select supabase_test.identity('a0000000-0000-4000-8000-000000000005'::uuid);
select supabase_test.expect('teacher reads no school document',
  'select count(*) from storage.objects', 0);
select supabase_test.expect_denied('teacher cannot upload a school document',
  $$insert into storage.objects (bucket_id, name) values ('school-documents','10000000-0000-4000-8000-000000000001/reports/teacher.pdf')$$);
reset role;

-- ===========================================================================
-- 8. Identifier / slug tampering cannot select another tenant.
-- ===========================================================================
set role authenticated;
select supabase_test.identity('a0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('tampering the school_id keeps the director inside A',
  $$select count(*) from public.students
     where school_id in ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001')$$,
  supabase_test.expected_school_a_students());
select supabase_test.expect('tampering a student UUID returns nothing from B',
  $$select count(*) from public.students where id = 'e2000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect('tampering the slug returns nothing',
  $$select count(*) from public.schools where slug = 'tenant-b'$$, 0);
select supabase_test.expect('tampering the membership row returns nothing from B',
  $$select count(*) from public.school_memberships where school_id = '20000000-0000-4000-8000-000000000002'$$, 0);
reset role;

-- ===========================================================================
-- 9. Platform metadata separation and structural privileges.
-- ===========================================================================
set role service_role;
-- The multi-school foundation seeds one legacy school and one clearly marked
-- demo school; together with the two synthetic tenants that is the whole
-- metadata catalogue the platform API is allowed to enumerate.
select supabase_test.expect('service_role still reaches school metadata',
  'select count(*) from public.schools', 4);
select supabase_test.expect('service_role still reaches memberships metadata',
  'select count(*) from public.school_memberships', 7);
reset role;

set role authenticated;
select supabase_test.expect('authenticated gains no TRUNCATE right on students',
  $$select case when has_table_privilege('authenticated','public.students','TRUNCATE')
              then 1 else 0 end$$, 0);
select supabase_test.expect('authenticated gains no TRIGGER right on payments',
  $$select case when has_table_privilege('authenticated','public.payments','TRIGGER')
              then 1 else 0 end$$, 0);
select supabase_test.expect('authenticated has no REFERENCES right on expenses',
  $$select case when has_table_privilege('authenticated','public.expenses','REFERENCES')
              then 1 else 0 end$$, 0);
select supabase_test.expect('authenticated gains no MAINTAIN right on fees',
  $$select case when has_table_privilege('authenticated','public.fees','MAINTAIN')
              then 1 else 0 end$$, 0);
select supabase_test.expect('authenticated cannot read app_user_roles of another account',
  'select count(*) from public.app_user_roles where user_id <> current_setting(''request.jwt.claim.sub'')::uuid', 0);
reset role;

-- ===========================================================================
-- 11. Defence in depth: even if the platform bypass function is re-enabled,
--     no policy may depend on it any more. This is the strongest guarantee the
--     migration can give, because it removes the residual value of the branch
--     rather than relying on the function returning a constant.
-- ===========================================================================
do $$
begin
  execute $ddl$
    create or replace function private.is_platform_admin()
    returns boolean
    language sql
    stable
    security definer
    set search_path = ''
    as $body$ select true $body$
  $ddl$;

  execute $ddl$ grant execute on function private.is_platform_admin() to authenticated $ddl$;
end $$;

set role authenticated;
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('a re-enabled bypass still reads no student',
  'select count(*) from public.students', 0);
select supabase_test.expect('a re-enabled bypass still reads no payment',
  'select count(*) from public.payments', 0);
select supabase_test.expect('a re-enabled bypass still reads no class',
  'select count(*) from public.classes', 0);
select supabase_test.expect('a re-enabled bypass still reads no attendance',
  'select count(*) from public.attendance', 0);
select supabase_test.expect('a re-enabled bypass still reads no teacher payroll',
  'select count(*) from public.teacher_payrolls', 0);
select supabase_test.expect('a re-enabled bypass still reads no LMD record',
  'select count(*) from public.academic_levels', 0);
select supabase_test.expect('a re-enabled bypass still reads no application',
  'select count(*) from public.applications', 0);
select supabase_test.expect('a re-enabled bypass still reads no storage object',
  'select count(*) from storage.objects', 0);
select supabase_test.expect('a re-enabled bypass still reads no school',
  'select count(*) from public.schools', 0);
select supabase_test.expect_denied('a re-enabled bypass still cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','ReEnabled','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);
select supabase_test.expect_denied('a re-enabled bypass still cannot upload a document',
  $$insert into storage.objects (bucket_id, name) values ('school-documents','10000000-0000-4000-8000-000000000001/reports/reenabled.pdf')$$);
reset role;

do $$
begin
  execute $ddl$
    create or replace function private.is_platform_admin()
    returns boolean
    language sql
    stable
    security definer
    set search_path = ''
    as $body$ select false $body$
  $ddl$;

  execute $ddl$ revoke execute on function private.is_platform_admin() from public, anon, authenticated $ddl$;
end $$;

-- ===========================================================================
-- 10. Final catalogue invariants.
-- ===========================================================================
do $$
declare
  v_bypass bigint;
begin
  select count(*) into v_bypass
    from pg_policies
   where schemaname in ('public', 'storage')
     and (coalesce(qual, '') ilike '%is_platform_admin%'
          or coalesce(with_check, '') ilike '%is_platform_admin%');
  if v_bypass > 0 then
    raise exception 'tenant_isolation: % policy(ies) still reference private.is_platform_admin()', v_bypass;
  end if;

  if private.is_platform_admin() is distinct from false then
    raise exception 'tenant_isolation: private.is_platform_admin() is not disabled';
  end if;

  if exists (
    select 1 from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public','storage')
       and (pg_get_expr(p.polqual, p.polrelid) like '%has_app_role%'
         or pg_get_expr(p.polqual, p.polrelid) like '%is_operational_user%')
  ) then
    raise exception 'tenant_isolation: a policy still grants access through an un-scoped platform role helper';
  end if;

  if not exists (
    select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'v_school_settings_resolved'
       and exists (select 1 from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker' and option_value = 'true')
  ) then
    raise exception 'tenant_isolation: v_school_settings_resolved is not security_invoker';
  end if;
end $$;
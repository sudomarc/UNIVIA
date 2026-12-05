-- Production-parity behavioural assertions for issue #309.
--
-- This file exercises the *schema Supabase Production actually has*: the legacy
-- baseline plus only the eight migrations recorded in the remote history
-- (20261124133350, 20261124134547, 20261125020535, 20261129003915,
-- 20261129003920, 20261129003924, 20261129003929, 20261129003933) and then the
-- corrective migration 20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql.
-- No academic, admissions or SaaS table exists in that shape, which is exactly
-- what makes this run a compatibility proof and not only a feature test.
--
-- Run order (see .github/workflows/ci.yml, postgres-tenant-isolation):
--   1. supabase/tests/fixtures/tenant_isolation_full_setup.sql
--   2. the eight migrations listed above, in version order
--   3. supabase/migrations/20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql
--   4. this file (it seeds and asserts in one transaction-less script)

create schema if not exists supabase_test;
grant usage on schema supabase_test to authenticated;

create or replace function supabase_test.expect(p_label text, p_sql text, p_expected bigint)
returns void language plpgsql security invoker as $$
declare v_got bigint;
begin
  execute p_sql into v_got;
  if v_got is distinct from p_expected then
    raise exception 'ASSERT %: expected %, got % (sql: %)', p_label, p_expected, v_got, p_sql;
  end if;
end $$;

create or replace function supabase_test.expect_affected(p_label text, p_sql text, p_expected bigint)
returns void language plpgsql security invoker as $$
declare v_got bigint;
begin
  execute p_sql;
  get diagnostics v_got = row_count;
  if v_got is distinct from p_expected then
    raise exception 'ASSERT %: expected % affected row(s), got % (sql: %)', p_label, p_expected, v_got, p_sql;
  end if;
end $$;

create or replace function supabase_test.expect_denied(p_label text, p_sql text)
returns void language plpgsql security invoker as $$
begin
  execute p_sql;
  raise exception 'ASSERT %: statement unexpectedly succeeded (sql: %)', p_label, p_sql;
exception
  when insufficient_privilege or check_violation or foreign_key_violation
    or not_null_violation or unique_violation then
    raise notice 'ASSERT %: correctly denied (% %)', p_label, sqlstate, sqlerrm;
end $$;

create or replace function supabase_test.identity(p_uuid uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uuid::text, false);
end $$;

revoke all on function supabase_test.expect(text, text, bigint) from public, anon;
grant execute on function supabase_test.expect(text, text, bigint) to authenticated, service_role;
revoke all on function supabase_test.expect_affected(text, text, bigint) from public, anon;
grant execute on function supabase_test.expect_affected(text, text, bigint) to authenticated, service_role;
revoke all on function supabase_test.expect_denied(text, text) from public, anon;
grant execute on function supabase_test.expect_denied(text, text) to authenticated, service_role;
grant execute on function supabase_test.identity(uuid) to authenticated;
grant usage on schema storage to authenticated;
grant usage on schema auth to authenticated;

-- ---------------------------------------------------------------------------
-- Seed: two synthetic establishments and every school role.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000001', 'platform-dev@example.invalid'),
  ('a0000000-0000-4000-8000-000000000001', 'director-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000002', 'admin-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000003', 'accountant-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000004', 'registrar-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000005', 'teacher-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000006', 'suspended-a@example.invalid'),
  ('b0000000-0000-4000-8000-000000000001', 'director-b@example.invalid')
on conflict (id) do nothing;

insert into public.schools (id, name, slug, status, is_demo) values
  ('10000000-0000-4000-8000-000000000001', 'Établissement A', 'tenant-a', 'active', false),
  ('20000000-0000-4000-8000-000000000002', 'Établissement B', 'tenant-b', 'active', false)
on conflict (id) do nothing;

insert into public.app_user_roles (user_id, role, is_active) values
  ('d0000000-0000-4000-8000-000000000001', 'dev', true)
on conflict (user_id) do nothing;

insert into public.school_memberships (school_id, user_id, role, status) values
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'director', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'admin', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'accountant', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'registrar', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'teacher', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 'registrar', 'suspended'),
  ('20000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'director', 'active')
on conflict (user_id) do nothing;

insert into public.teachers (id, school_id, nom, prenom, email, hourly_rate_gnf, is_demo) values
  ('a1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'EnseignantA', 'Fictif', 'teacher-a@example.invalid', 15000, false),
  ('b1000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'EnseignantB', 'Fictif', 'teacher-b@example.invalid', 15000, false)
on conflict (id) do nothing;

update public.school_memberships
   set teacher_id = 'a1000000-0000-4000-8000-000000000001'
 where user_id = 'a0000000-0000-4000-8000-000000000005';

insert into public.classes (id, school_id, nom, niveau, is_demo) values
  ('c1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'L1-A', 'universite', false),
  ('c1000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'L1-B', 'universite', false),
  ('c2000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'L1-A', 'universite', false)
on conflict (id) do nothing;

insert into public.students (id, school_id, nom, prenom, classe_id, is_demo) values
  ('e1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'ÉlèveA1', 'Fictif', 'c1000000-0000-4000-8000-000000000001', false),
  ('e1000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'ÉlèveA2', 'Fictif', 'c1000000-0000-4000-8000-000000000001', false),
  ('e1000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'ÉlèveA3', 'Fictif', 'c1000000-0000-4000-8000-000000000002', false),
  ('e2000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'ÉlèveB1', 'Fictif', 'c2000000-0000-4000-8000-000000000001', false)
on conflict (id) do nothing;

insert into public.courses (id, school_id, nom, classe_id, teacher_id, salle, jour_semaine, heure_debut, heure_fin, enseignant, is_demo) values
  ('cc100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Mathématiques L1-A', 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'Salle 1', 1, time '08:00', time '10:00', 'EnseignantA Fictif', false),
  ('cc100000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Physique L1-B', 'c1000000-0000-4000-8000-000000000002', null, 'Salle 2', 2, time '08:00', time '10:00', 'Autre Enseignant', false),
  ('cc200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Mathématiques L1-A', 'c2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Salle 1', 1, time '08:00', time '10:00', 'EnseignantB Fictif', false)
on conflict (id) do nothing;

insert into public.attendance (id, school_id, student_id, course_id, classe_id, scanned_at, statut, source) values
  ('ab100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'cc100000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', timestamptz '2026-10-05 08:00:00+00', 'present', 'scan'),
  ('ab200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'cc200000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', timestamptz '2026-10-05 08:00:00+00', 'present', 'scan')
on conflict (id) do nothing;

insert into public.fees (id, school_id, classe_id, libelle, annee_scolaire, montant_gnf, echeance) values
  ('f1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Frais L1-A', '2026-2027', 500000, date '2026-12-15'),
  ('f2000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000001', 'Frais L1-A', '2026-2027', 700000, date '2026-12-15')
on conflict (id) do nothing;

insert into public.payments (id, school_id, student_id, fee_id, montant_gnf, recu_le, note) values
  ('ba100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 500000, date '2026-11-20', 'Règlement fictif'),
  ('ba200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 700000, date '2026-11-20', 'Règlement fictif')
on conflict (id) do nothing;

insert into public.expenses (id, school_id, libelle, categorie, montant_gnf, date_depense, note) values
  ('bc100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Fournitures', 'fournitures', 850000, date '2026-11-05', 'Donnée fictive'),
  ('bc200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Fournitures', 'fournitures', 120000, date '2026-11-05', 'Donnée fictive')
on conflict (id) do nothing;

insert into public.teacher_payrolls (id, school_id, teacher_id, teacher_name, month_start, total_hours, hourly_rate_gnf, salary_gnf, is_demo) values
  ('bd100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'EnseignantA Fictif', date '2026-11-01', 10, 15000, 150000, false),
  ('bd200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'EnseignantB Fictif', date '2026-11-01', 10, 15000, 150000, false)
on conflict (id) do nothing;

insert into public.teacher_activities (id, school_id, teacher_id, activity_date, subject, classe_id, hours, note, validated, is_demo) values
  ('be100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', date '2026-10-06', 'Mathématiques', 'c1000000-0000-4000-8000-000000000001', 2, 'Activité fictive', false, false),
  ('be200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', date '2026-10-06', 'Mathématiques', 'c2000000-0000-4000-8000-000000000001', 2, 'Activité fictive', false, false)
on conflict (id) do nothing;

insert into public.audit_logs (school_id, actor_id, actor_role, action, entity_table, entity_id, reason) values
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'director', 'INSERT', 'students', 'e1000000-0000-4000-8000-000000000001', 'Création fictive'),
  ('20000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'director', 'INSERT', 'students', 'e2000000-0000-4000-8000-000000000001', 'Création fictive')
on conflict do nothing;

insert into storage.objects (id, bucket_id, name, owner) values
  ('01111111-1111-4111-8111-111111111111', 'school-documents', '10000000-0000-4000-8000-000000000001/transcripts/releve-a1.pdf', 'a0000000-0000-4000-8000-000000000001'),
  ('02222222-2222-4222-8222-222222222222', 'school-documents', '20000000-0000-4000-8000-000000000002/transcripts/releve-b1.pdf', 'b0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Assertions on the Production-shaped schema.
-- ---------------------------------------------------------------------------
-- Expected counts, computed with owner privileges so the assertions stay
-- independent of how many audit rows the seed triggers happen to write.
drop table if exists supabase_test.expected_audit_rows;
create table supabase_test.expected_audit_rows as
select s.slug,
       (select count(*) from public.audit_logs a where a.school_id = s.id) as rows
  from public.schools s
 order by s.slug;
revoke all on supabase_test.expected_audit_rows from public, anon, authenticated;
grant select on supabase_test.expected_audit_rows to authenticated;

set role authenticated;

select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('PROD PARITY: DEV reads no student',
  'select count(*) from public.students', 0);
select supabase_test.expect('PROD PARITY: DEV reads no class',
  'select count(*) from public.classes', 0);
select supabase_test.expect('PROD PARITY: DEV reads no course',
  'select count(*) from public.courses', 0);
select supabase_test.expect('PROD PARITY: DEV reads no attendance',
  'select count(*) from public.attendance', 0);
select supabase_test.expect('PROD PARITY: DEV reads no teacher',
  'select count(*) from public.teachers', 0);
select supabase_test.expect('PROD PARITY: DEV reads no teacher activity',
  'select count(*) from public.teacher_activities', 0);
select supabase_test.expect('PROD PARITY: DEV reads no payroll',
  'select count(*) from public.teacher_payrolls', 0);
select supabase_test.expect('PROD PARITY: DEV reads no fee',
  'select count(*) from public.fees', 0);
select supabase_test.expect('PROD PARITY: DEV reads no payment',
  'select count(*) from public.payments', 0);
select supabase_test.expect('PROD PARITY: DEV reads no expense',
  'select count(*) from public.expenses', 0);
select supabase_test.expect('PROD PARITY: DEV reads no audit row',
  'select count(*) from public.audit_logs', 0);
select supabase_test.expect('PROD PARITY: DEV reads no membership',
  'select count(*) from public.school_memberships', 0);
select supabase_test.expect('PROD PARITY: DEV reads no school',
  'select count(*) from public.schools', 0);
select supabase_test.expect('PROD PARITY: DEV reads no storage object',
  'select count(*) from storage.objects', 0);
select supabase_test.expect_denied('PROD PARITY: DEV cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','DevInsert','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);
select supabase_test.expect_affected('PROD PARITY: DEV cannot update a student',
  $$update public.students set nom = 'DevUpdate' where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_affected('PROD PARITY: DEV cannot delete a payment',
  $$delete from public.payments where id = 'ba100000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('PROD PARITY: DEV cannot record a payment',
  $$insert into public.payments (school_id, student_id, fee_id, montant_gnf)
    values ('10000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001',1000)$$);
select supabase_test.expect_denied('PROD PARITY: DEV cannot record an expense',
  $$insert into public.expenses (school_id, libelle, categorie, montant_gnf, date_depense)
    values ('10000000-0000-4000-8000-000000000001','Dépense DEV','autre',1000, date '2026-11-20')$$);
select supabase_test.expect_denied('PROD PARITY: DEV cannot upload a document',
  $$insert into storage.objects (bucket_id, name) values ('school-documents','10000000-0000-4000-8000-000000000001/reports/dev.pdf')$$);

select supabase_test.identity('a0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('PROD PARITY: director reads school A students',
  'select count(*) from public.students', 3);
select supabase_test.expect('PROD PARITY: director sees only its own school',
  'select count(*) from public.schools', 1);
select supabase_test.expect('PROD PARITY: director sees only its own membership',
  'select count(*) from public.school_memberships', 1);
-- The finance role matrix is issue #304, a separate open issue. This run only
-- asserts that the platform bypass is gone: the role set stays exactly what the
-- Production-applied migrations produced.
select supabase_test.expect('PROD PARITY: director keeps the Production finance role set',
  'select count(*) from public.payments', 1);
select supabase_test.expect('PROD PARITY: director keeps the Production expense role set',
  'select count(*) from public.expenses', 1);
-- Only the non-sensitive summary columns are granted to authenticated, so the
-- count must not reference school_id: the audit rows of school B are invisible
-- because RLS filters them, exactly as Production behaves today.
-- Only the non-sensitive summary columns are granted to authenticated, so the
-- assertion counts rows rather than filtering on school_id.
select supabase_test.expect('PROD PARITY: director reads every school A audit row',
  $$select case when (select count(*) from public.audit_logs)
                 = (select rows from supabase_test.expected_audit_rows where slug = 'tenant-a')
            then 1 else 0 end$$, 1);
select supabase_test.expect('PROD PARITY: director reads school A documents (storage)',
  'select count(*) from storage.objects', 1);
select supabase_test.expect_affected('PROD PARITY: director keeps update rights in own tenant',
  $$update public.students set prenom = 'Fictif' where id = 'e1000000-0000-4000-8000-000000000001'$$, 1);

select supabase_test.identity('a0000000-0000-4000-8000-000000000003'::uuid);
select supabase_test.expect('PROD PARITY: accountant reads school A payments',
  'select count(*) from public.payments', 1);
select supabase_test.expect('PROD PARITY: accountant reads school A expenses',
  'select count(*) from public.expenses', 1);
select supabase_test.expect('PROD PARITY: accountant cannot read school B payments',
  'select count(*) from public.payments where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect_affected('PROD PARITY: accountant keeps write rights in own tenant',
  $$update public.payments set note = 'Rapproché' where id = 'ba100000-0000-4000-8000-000000000001'$$, 1);

select supabase_test.identity('a0000000-0000-4000-8000-000000000005'::uuid);
select supabase_test.expect('PROD PARITY: teacher sees only students of assigned classes',
  'select count(*) from public.students', 2);
select supabase_test.expect('PROD PARITY: teacher sees only own courses',
  'select count(*) from public.courses', 1);
select supabase_test.expect('PROD PARITY: teacher cannot read school B students',
  'select count(*) from public.students where school_id = ''20000000-0000-4000-8000-000000000002''', 0);
select supabase_test.expect('PROD PARITY: teacher cannot read payments',
  'select count(*) from public.payments', 0);
select supabase_test.expect('PROD PARITY: teacher sees only own payroll rows',
  'select count(*) from public.teacher_payrolls', 1);

select supabase_test.identity('b0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('PROD PARITY: director B reads only school B students',
  'select count(*) from public.students', 1);
select supabase_test.expect('PROD PARITY: director B cannot read school A students',
  'select count(*) from public.students where school_id = ''10000000-0000-4000-8000-000000000001''', 0);
select supabase_test.expect_affected('PROD PARITY: director B cannot update school A student',
  $$update public.students set nom = 'CrossTenant' where id = 'e1000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect_denied('PROD PARITY: director B cannot record a payment for school A',
  $$insert into public.payments (school_id, student_id, fee_id, montant_gnf)
    values ('20000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000001','f2000000-0000-4000-8000-000000000001',1000)$$);
select supabase_test.expect('PROD PARITY: director B cannot read school A documents (storage)',
  $$select count(*) from storage.objects where name like '10000000-0000-4000-8000-000000000001/%'$$, 0);
select supabase_test.expect('PROD PARITY: director B reads only school B audit rows',
  $$select case when (select count(*) from public.audit_logs)
                 = (select rows from supabase_test.expected_audit_rows where slug = 'tenant-b')
            then 1 else 0 end$$, 1);

select supabase_test.identity('a0000000-0000-4000-8000-000000000006'::uuid);
select supabase_test.expect('PROD PARITY: suspended membership grants nothing',
  'select count(*) from public.students', 0);
select supabase_test.expect_denied('PROD PARITY: suspended membership cannot insert a student',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Suspended','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);

select supabase_test.identity('a0000000-0000-4000-8000-000000000007'::uuid);
select supabase_test.expect('PROD PARITY: identity without membership grants nothing',
  'select count(*) from public.students', 0);
select supabase_test.expect('PROD PARITY: identity without membership reads no school',
  'select count(*) from public.schools', 0);
reset role;

-- Identifier and slug tampering.
set role authenticated;
select supabase_test.identity('a0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('PROD PARITY: tampered school_id stays inside A',
  $$select count(*) from public.students
     where school_id in ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001')$$, 3);
select supabase_test.expect('PROD PARITY: tampered student UUID returns nothing from B',
  $$select count(*) from public.students where id = 'e2000000-0000-4000-8000-000000000001'$$, 0);
select supabase_test.expect('PROD PARITY: tampered slug returns nothing',
  $$select count(*) from public.schools where slug = 'tenant-b'$$, 0);
reset role;

-- Defence in depth: re-enabling the bypass must still grant nothing.
do $$
begin
  execute $ddl$
    create or replace function private.is_platform_admin()
    returns boolean language sql stable security definer set search_path = ''
    as $body$ select true $body$
  $ddl$;
  execute $ddl$ grant execute on function private.is_platform_admin() to authenticated $ddl$;
end $$;

set role authenticated;
select supabase_test.identity('d0000000-0000-4000-8000-000000000001'::uuid);
select supabase_test.expect('PROD PARITY: a re-enabled bypass still reads no student',
  'select count(*) from public.students', 0);
select supabase_test.expect('PROD PARITY: a re-enabled bypass still reads no payment',
  'select count(*) from public.payments', 0);
select supabase_test.expect('PROD PARITY: a re-enabled bypass still reads no class',
  'select count(*) from public.classes', 0);
select supabase_test.expect_denied('PROD PARITY: a re-enabled bypass still cannot insert',
  $$insert into public.students (id, school_id, nom, prenom, classe_id, is_demo)
    values ('e9000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','ReEnabled','Fictif','c1000000-0000-4000-8000-000000000001',false)$$);
reset role;

do $$
begin
  execute $ddl$
    create or replace function private.is_platform_admin()
    returns boolean language sql stable security definer set search_path = ''
    as $body$ select false $body$
  $ddl$;
  execute $ddl$ revoke execute on function private.is_platform_admin() from public, anon, authenticated $ddl$;
end $$;

-- Final catalogue invariants on the Production-shaped schema.
do $$
declare
  v_bypass bigint;
begin
  select count(*) into v_bypass
    from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'storage')
       and (pg_get_expr(p.polqual, p.polrelid) like '%is_platform_admin%'
            or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%is_platform_admin%');
  if v_bypass > 0 then
    raise exception 'PROD PARITY: % policy(ies) still reference private.is_platform_admin()', v_bypass;
  end if;

  if private.is_platform_admin() is distinct from false then
    raise exception 'PROD PARITY: private.is_platform_admin() is not disabled';
  end if;
end $$;
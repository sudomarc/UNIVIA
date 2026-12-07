-- Synthetic tenant isolation seed: two establishments, every school role, a
-- suspended member, an identity without membership and one platform DEV account.
-- Every value here is fictional; nothing is read from or written to a real
-- establishment. Run only on the ephemeral PostgreSQL 17 service, after the
-- full ordered migration chain.

-- ---------------------------------------------------------------------------
-- Identities (Auth users are referenced by FKs from the tenant tables)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000001', 'platform-dev@example.invalid'),
  ('a0000000-0000-4000-8000-000000000001', 'director-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000002', 'admin-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000003', 'accountant-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000004', 'registrar-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000005', 'teacher-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000006', 'suspended-a@example.invalid'),
  ('a0000000-0000-4000-8000-000000000007', 'no-membership@example.invalid'),
  ('b0000000-0000-4000-8000-000000000001', 'director-b@example.invalid')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Establishments
-- ---------------------------------------------------------------------------
insert into public.schools (id, name, slug, status, is_demo) values
  ('10000000-0000-4000-8000-000000000001', 'Établissement A', 'tenant-a', 'active', false),
  ('20000000-0000-4000-8000-000000000002', 'Établissement B', 'tenant-b', 'active', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Platform registry: a single active DEV account, no school membership.
-- ---------------------------------------------------------------------------
insert into public.app_user_roles (user_id, role, is_active) values
  ('d0000000-0000-4000-8000-000000000001', 'dev', true)
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Memberships: at most one per identity, one establishment per identity.
-- ---------------------------------------------------------------------------
insert into public.school_memberships (school_id, user_id, role, status) values
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'director', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'admin', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'accountant', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'registrar', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'teacher', 'active'),
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 'registrar', 'suspended'),
  ('20000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'director', 'active')
on conflict (user_id) do nothing;

-- The seed runs as the migration owner, so the audit trigger records the
-- identity of the acting establishment director. No real account is involved.
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001'::uuid::text, false);

-- ---------------------------------------------------------------------------
-- Teachers (a teacher membership requires a same-school teacher record)
-- ---------------------------------------------------------------------------
insert into public.teachers (id, school_id, nom, prenom, email, hourly_rate_gnf, is_demo) values
  ('a1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'EnseignantA', 'Fictif', 'teacher-a@example.invalid', 15000, false),
  ('b1000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'EnseignantB', 'Fictif', 'teacher-b@example.invalid', 15000, false)
on conflict (id) do nothing;

update public.school_memberships
   set teacher_id = 'a1000000-0000-4000-8000-000000000001'
 where user_id = 'a0000000-0000-4000-8000-000000000005';

-- ---------------------------------------------------------------------------
-- Academic structure of establishment A
-- ---------------------------------------------------------------------------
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

insert into public.courses (id, school_id, nom, classe_id, teacher_id, salle, jour_semaine, heure_debut, heure_fin, enseignant, is_demo, teacher_attendance_tracking_from) values
  ('cc100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Mathématiques L1-A', 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'Salle 1', 1, time '08:00', time '10:00', 'EnseignantA Fictif', false, date '2026-09-01'),
  ('cc100000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Physique L1-B', 'c1000000-0000-4000-8000-000000000002', null, 'Salle 2', 2, time '08:00', time '10:00', 'Autre Enseignant', false, date '2026-09-01'),
  ('cc200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Mathématiques L1-A', 'c2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Salle 1', 1, time '08:00', time '10:00', 'EnseignantB Fictif', false, date '2026-09-01')
on conflict (id) do nothing;

insert into public.attendance (id, school_id, student_id, course_id, classe_id, scanned_at, statut, source) values
  ('ab100000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'cc100000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', timestamptz '2026-10-05 08:00:00+00', 'present', 'scan'),
  ('ab200000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'cc200000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', timestamptz '2026-10-05 08:00:00+00', 'present', 'scan')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Finance of both establishments
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Audit rows of both establishments
-- ---------------------------------------------------------------------------
insert into public.audit_logs (school_id, actor_id, actor_role, action, entity_table, entity_id, reason) values
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'director', 'INSERT', 'students', 'e1000000-0000-4000-8000-000000000001', 'Création fictive'),
  ('20000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'director', 'INSERT', 'students', 'e2000000-0000-4000-8000-000000000001', 'Création fictive')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Storage objects in the private school-documents bucket:
-- <school_uuid>/<resource>/<filename>
-- ---------------------------------------------------------------------------
insert into storage.objects (id, bucket_id, name, owner) values
  ('01111111-1111-4111-8111-111111111111', 'school-documents', '10000000-0000-4000-8000-000000000001/transcripts/releve-a1.pdf', 'a0000000-0000-4000-8000-000000000001'),
  ('02222222-2222-4222-8222-222222222222', 'school-documents', '20000000-0000-4000-8000-000000000002/transcripts/releve-b1.pdf', 'b0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- Matricules are server-assigned by private.assign_student_identifiers(); the
-- assertions must never rely on a caller-chosen value.
-- ---------------------------------------------------------------------------
-- Row-count helpers used by the assertions.
-- ---------------------------------------------------------------------------
create schema if not exists supabase_test;
grant usage on schema supabase_test to authenticated;
-- Supabase grants schema usage by default; the synthetic cluster must mirror it
-- so the Storage assertions run as the same roles as production.
grant usage on schema storage to authenticated;
grant usage on schema auth to authenticated;
create or replace function supabase_test.expected_school_a_students()
returns bigint language sql immutable as $$ select 3::bigint $$;
create or replace function supabase_test.expected_school_b_students()
returns bigint language sql immutable as $$ select 1::bigint $$;
grant execute on function supabase_test.expected_school_a_students() to authenticated;
grant execute on function supabase_test.expected_school_b_students() to authenticated;
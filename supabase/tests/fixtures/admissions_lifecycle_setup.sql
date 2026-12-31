-- Synthetic fixture for the full Admissions candidate lifecycle; CI only.
--
-- This fixture never connects to Supabase. It runs on an ephemeral PostgreSQL 17
-- service after `foundational_migrations_bootstrap.sql` and the LMD/Admissions
-- migrations, and adds only the columns of the real Production schema that the
-- conversion path writes into `public.students` (the bootstrap table is a stub).
--
-- All identifiers are fixed and synthetic: no real person, school or payment.

-- ---------------------------------------------------------------------------
-- 1. Session context: make auth.uid() / school role resolvable under SET ROLE
-- ---------------------------------------------------------------------------
grant usage on schema auth, storage to authenticated;
grant execute on function auth.uid() to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
-- Production grants school staff SELECT on students; the bootstrap stub does not.
grant select on public.students to authenticated;
alter table storage.objects enable row level security;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function private.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select school_id
  from public.school_memberships
  where user_id = (select auth.uid())
    and status = 'active'
  limit 1
$$;

create or replace function private.current_school_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.school_memberships
  where user_id = (select auth.uid())
    and status = 'active'
  limit 1
$$;

grant execute on function private.current_school_id() to authenticated;
grant execute on function private.current_school_role() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Bring the stub `students` table up to the columns the conversion writes
-- ---------------------------------------------------------------------------
alter table public.students add column if not exists code_qr text;
alter table public.students add column if not exists nom text;
alter table public.students add column if not exists prenom text;
alter table public.students add column if not exists classe_id uuid;
alter table public.students add column if not exists email text;
alter table public.students add column if not exists telephone text;
alter table public.students add column if not exists is_demo boolean not null default false;
alter table public.students alter column id set default gen_random_uuid();
alter table public.students add column if not exists school_id uuid;
alter table public.classes add column if not exists school_id uuid;
alter table public.classes add column if not exists name text;
alter table public.schools add column if not exists name text;
alter table public.schools add column if not exists slug text;
alter table public.schools add column if not exists is_demo boolean not null default false;

-- ---------------------------------------------------------------------------
-- 3. Two schools, four staff roles and one candidate
-- ---------------------------------------------------------------------------
insert into auth.users(id) values
 ('aaaaaaaa-0000-4000-8000-000000000001'), -- candidate
 ('aaaaaaaa-0000-4000-8000-000000000002'), -- admissions officer
 ('aaaaaaaa-0000-4000-8000-000000000003'), -- director
 ('aaaaaaaa-0000-4000-8000-000000000004'), -- registrar (Scolarité)
 ('aaaaaaaa-0000-4000-8000-000000000005'), -- admin
 ('aaaaaaaa-0000-4000-8000-000000000006'), -- admissions officer, other tenant
 ('aaaaaaaa-0000-4000-8000-000000000007') -- second candidate (cross-candidate controls)
on conflict (id) do nothing;

insert into public.schools (id, name, slug, is_demo) values
 ('11111111-1111-4111-8111-111111111111', 'Établissement Synthétique A', 'synthetique-a', false),
 ('22222222-2222-4222-8222-222222222222', 'Établissement Synthétique B', 'synthetique-b', false)
on conflict (id) do nothing;

insert into public.school_memberships (school_id, user_id, role, status) values
 ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000002', 'admissions', 'active'),
 ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000003', 'director', 'active'),
 ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000004', 'registrar', 'active'),
 ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000005', 'admin', 'active'),
 ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-0000-4000-8000-000000000006', 'admissions', 'active')
on conflict do nothing;

insert into public.school_entitlements (school_id, active_modules) values
 ('11111111-1111-4111-8111-111111111111', array['admissions']),
 ('22222222-2222-4222-8222-222222222222', array['admissions'])
on conflict (school_id) do update set active_modules = excluded.active_modules;

insert into public.school_subscriptions (school_id, status, current_period_end) values
 ('11111111-1111-4111-8111-111111111111', 'active', now() + interval '1 year'),
 ('22222222-2222-4222-8222-222222222222', 'active', now() + interval '1 year')
on conflict (school_id) do update
set status = excluded.status, current_period_end = excluded.current_period_end;

-- Activate a versioned Admissions workflow before fixture applications are
-- inserted, so the lifecycle exercises binding and the actual status trigger.
insert into public.admission_workflows
  (id, school_id, workflow_key, draft_definition, draft_updated_by)
values (
  'aaaaaaaa-0000-4000-8000-000000000020',
  '11111111-1111-4111-8111-111111111111',
  'admissions-lifecycle',
  '{
    "id":"admissions-lifecycle",
    "caseType":"admissions",
    "version":1,
    "initialState":"draft",
    "states":["draft","submitted","under_review","accepted","rejected","converted"],
    "transitions":[
      {"id":"submit","from":"draft","to":"submitted","requiredPermission":"candidate.submit"},
      {"id":"review","from":"submitted","to":"under_review","requiredPermission":"admissions.write"},
      {"id":"accept","from":"under_review","to":"accepted","requiredPermission":"admissions.decide","reasonRequired":true},
      {"id":"reject","from":"under_review","to":"rejected","requiredPermission":"admissions.decide","reasonRequired":true},
      {"id":"convert","from":"accepted","to":"converted","requiredPermission":"scolarite.convert"}
    ]
  }'::jsonb,
  'aaaaaaaa-0000-4000-8000-000000000003'
)
on conflict (id) do nothing;

insert into public.admission_workflow_versions
  (id, workflow_id, school_id, version, definition, published_by)
values (
  'aaaaaaaa-0000-4000-8000-000000000021',
  'aaaaaaaa-0000-4000-8000-000000000020',
  '11111111-1111-4111-8111-111111111111',
  1,
  (select draft_definition from public.admission_workflows
   where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
  'aaaaaaaa-0000-4000-8000-000000000003'
)
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000003', false);
set role authenticated;
select public.activate_admission_workflow(
  'aaaaaaaa-0000-4000-8000-000000000020',
  'aaaaaaaa-0000-4000-8000-000000000021'
);
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ---------------------------------------------------------------------------
-- 4. Academic references for school A (and one for school B)
-- ---------------------------------------------------------------------------
insert into public.academic_years (id, school_id, label, start_date, end_date) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', '2026-2027', '2026-09-01', '2027-07-31'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', '2026-2027', '2026-09-01', '2027-07-31')
on conflict (id) do nothing;

insert into public.lmd_levels (id, school_id, name, code, cycle_order) values
 ('11111111-1111-4111-8111-111111111110', '11111111-1111-4111-8111-111111111111', 'Licence', 'L', 1),
 ('22222222-2222-4222-8222-222222222220', '22222222-2222-4222-8222-222222222222', 'Licence', 'L', 1)
on conflict (id) do nothing;

insert into public.faculties (id, school_id, name, code) values
 ('ffffffff-0000-4000-8000-00000000000f', '11111111-1111-4111-8111-111111111111', 'Sciences', 'SCI'),
 ('ffffffff-0000-4000-8000-00000000001f', '22222222-2222-4222-8222-222222222222', 'Sciences', 'SCI')
on conflict (id) do nothing;

insert into public.departments (id, school_id, faculty_id, name, code) values
 ('dddddddd-0000-4000-8000-00000000000d', '11111111-1111-4111-8111-111111111111',
  'ffffffff-0000-4000-8000-00000000000f', 'Informatique', 'INFO'),
 ('eeeeeeee-0000-4000-8000-00000000000d', '22222222-2222-4222-8222-222222222222',
  'ffffffff-0000-4000-8000-00000000001f', 'Informatique', 'INFO')
on conflict (id) do nothing;

insert into public.programs (id, school_id, department_id, lmd_level_id, name, code, degree_type) values
 ('aaaaaaaa-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
  'dddddddd-0000-4000-8000-00000000000d', '11111111-1111-4111-8111-111111111110',
  'Licence Informatique', 'LINF', 'Licence'),
 ('bbbbbbbb-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222',
  'eeeeeeee-0000-4000-8000-00000000000d', '22222222-2222-4222-8222-222222222220',
  'Licence Informatique B', 'LINFB', 'Licence'),
 ('dddddddd-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
  'dddddddd-0000-4000-8000-00000000000d', '11111111-1111-4111-8111-111111111110',
  'Licence Mathematiques', 'LMAT', 'Licence')
on conflict (id) do nothing;

insert into public.classes (id, school_id, name) values
 ('cccccccc-0000-4000-8000-00000000000c', '11111111-1111-4111-8111-111111111111', 'L1-A')
on conflict (id) do nothing;

insert into public.curriculum_versions
 (id, school_id, program_id, academic_year_id, version, effective_from, total_credits, is_published) values
 ('aaaaaaaa-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'v1', '2026-09-01', 180, true),
 ('bbbbbbbb-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-0000-4000-8000-000000000004', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'v1', '2026-09-01', 180, true),
 ('dddddddd-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111',
  'dddddddd-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'v1', '2026-09-01', 180, true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Candidate, admission programme, draft application and its verified piece
-- ---------------------------------------------------------------------------
insert into public.candidates (id, email, full_name) values
 ('aaaaaaaa-0000-4000-8000-000000000001', 'candidat-synthetique@example.invalid', 'Alpha Diallo')
on conflict (id) do nothing;

insert into public.admission_programs
 (id, school_id, program_id, academic_year_id, is_published, required_documents) values
 ('aaaaaaaa-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true,
  '["birth_certificate"]'::jsonb),
 ('bbbbbbbb-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-0000-4000-8000-000000000004', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true,
  '["birth_certificate"]'::jsonb)
on conflict (id) do nothing;

insert into public.applications
 (id, candidate_id, admission_program_id, school_id, reference, status, form_data) values
 ('aaaaaaaa-0000-4000-8000-000000000009', 'aaaaaaaa-0000-4000-8000-000000000001',
  'aaaaaaaa-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
  'SYNTH-LIFECYCLE-0001', 'draft', '{"nom":"Diallo"}'::jsonb)
on conflict (id) do nothing;

insert into public.application_documents
 (id, application_id, document_type, file_name, file_size, mime_type, storage_path,
  verification_status, verified)
values
 ('eeeeeeee-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000009',
  'birth_certificate', 'acte-naissance.pdf', 2048, 'application/pdf',
  'aaaaaaaa-0000-4000-8000-000000000001/acte-naissance.pdf', 'verified', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 5b. Deuxieme candidature du meme candidat dans l'ecole A, deja decise.
-- Sert a verifier qu'une deuxieme conversion du meme candidat ne cree pas
-- un second dossier etudiant (un candidat = un dossier par etablissement).
-- ---------------------------------------------------------------------------
insert into public.admission_programs
 (id, school_id, program_id, academic_year_id, is_published, required_documents) values
 ('cccccccc-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
  'dddddddd-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true,
  '["birth_certificate"]'::jsonb)
on conflict (id) do nothing;

insert into public.applications
 (id, candidate_id, admission_program_id, school_id, reference, status, form_data,
  decided_by, decided_at, decision_reason) values
 ('dddddddd-0000-4000-8000-00000000000d', 'aaaaaaaa-0000-4000-8000-000000000001',
  'cccccccc-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
  'SYNTH-DOUBLE-0004', 'accepted', '{"nom":"Diallo"}'::jsonb,
  'aaaaaaaa-0000-4000-8000-000000000003', now()::timestamptz, 'Admission prononcee.')
on conflict (id) do nothing;

insert into public.application_documents
 (id, application_id, document_type, file_name, file_size, mime_type, storage_path,
  verification_status, verified) values
 ('eeeeeeee-0000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-00000000000d',
  'birth_certificate', 'acte-naissance-double.pdf', 2048, 'application/pdf',
  'aaaaaaaa-0000-4000-8000-000000000001/dddddddd-0000-4000-8000-00000000000d/acte.pdf',
  'verified', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Cross-candidate / cross-application isolation fixtures
-- ---------------------------------------------------------------------------
-- Candidate 1 holds a second, school-B application awaiting additional
-- documents; candidate 2 holds a draft in school A. Neither candidate may see,
-- mutate or read the Storage object of the other.
insert into public.candidates (id, email, full_name) values
 ('aaaaaaaa-0000-4000-8000-000000000007', 'candidat-synthetique-2@example.invalid', 'Beta Camara')
on conflict (id) do nothing;

insert into public.applications
  (id, candidate_id, admission_program_id, school_id, reference, status, form_data) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001',
   'bbbbbbbb-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222222',
   'SYNTH-RESUBMIT-0002', 'additional_docs_requested', '{"nom":"Diallo"}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000007',
   'aaaaaaaa-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
   'SYNTH-FOREIGN-0003', 'draft', '{"nom":"Camara"}'::jsonb)
on conflict (id) do nothing;

insert into public.application_documents
  (id, application_id, document_type, file_name, file_size, mime_type, storage_path,
   verification_status, verified)
values
  ('eeeeeeee-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000011',
   'birth_certificate', 'acte-naissance-resoumission.pdf', 2048, 'application/pdf',
   'aaaaaaaa-0000-4000-8000-000000000001/aaaaaaaa-0000-4000-8000-000000000011/acte.pdf',
   'pending', false),
  ('eeeeeeee-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000012',
   'birth_certificate', 'acte-naissance-candidat-2.pdf', 2048, 'application/pdf',
   'aaaaaaaa-0000-4000-8000-000000000007/aaaaaaaa-0000-4000-8000-000000000012/acte.pdf',
   'pending', false)
on conflict (id) do nothing;

insert into storage.objects (bucket_id, name) values
  ('admission-documents', 'aaaaaaaa-0000-4000-8000-000000000001/aaaaaaaa-0000-4000-8000-000000000011/acte.pdf'),
  ('admission-documents', 'aaaaaaaa-0000-4000-8000-000000000007/aaaaaaaa-0000-4000-8000-000000000012/acte.pdf')
on conflict (id) do nothing;

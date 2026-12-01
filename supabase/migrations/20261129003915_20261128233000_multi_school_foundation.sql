-- UNIVIA multi-school foundation + production demonstration school.
-- Additive only: existing records are assigned to the legacy school; no production
-- migration is executed by this PR. Apply to the existing Production project only after
-- a verified backup, CI/code checks, human review and explicit maintainer authorization.

begin;

create table if not exists public.schools (
  id uuid primary key,
  name text not null check (length(btrim(name)) between 2 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_memberships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('director', 'admin', 'accountant', 'registrar', 'teacher')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  unique (user_id),
  unique (school_id, id)
);

insert into public.schools (id, name, slug, status, is_demo)
values
  ('11111111-1111-4111-8111-111111111111', 'Établissement principal', 'principal', 'active', false),
  ('22222222-2222-4222-8222-222222222222', 'Institut Horizon de Conakry', 'institut-horizon-conakry', 'active', true)
on conflict (id) do nothing;

-- Keep the current single-school installation working while assigning all existing
-- records to the legacy school. New school users are not created by this migration.
alter table public.classes add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.students add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.courses add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.attendance add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.fees add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.payments add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.expenses add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.teachers add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.teacher_activities add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.teacher_payrolls add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';
alter table public.audit_logs add column if not exists school_id uuid
  not null default '11111111-1111-4111-8111-111111111111';

alter table public.classes add constraint classes_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.students add constraint students_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.courses add constraint courses_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.attendance add constraint attendance_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.fees add constraint fees_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.payments add constraint payments_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.expenses add constraint expenses_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.teachers add constraint teachers_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.teacher_activities add constraint teacher_activities_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.teacher_payrolls add constraint teacher_payrolls_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;
alter table public.audit_logs add constraint audit_logs_school_id_fkey
  foreign key (school_id) references public.schools(id) on delete restrict;

-- Existing ADMIN accounts remain attached to the existing school. DEV remains a
-- platform-level role and is deliberately not assigned to a school.
insert into public.school_memberships (school_id, user_id, role, status)
select
  '11111111-1111-4111-8111-111111111111'::uuid,
  r.user_id,
  'admin',
  'active'
from public.app_user_roles r
where r.role = 'admin' and r.is_active is true
on conflict (user_id) do nothing;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.school_id
  from public.school_memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
  limit 1
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and r.role = 'dev'
      and r.is_active is true
  )
$$;

revoke all on function private.current_school_id() from public, anon;
revoke all on function private.is_platform_admin() from public, anon;
grant execute on function private.current_school_id() to authenticated;
grant execute on function private.is_platform_admin() to authenticated;

-- Composite unique keys make cross-school references impossible even if a client
-- submits another school's UUID.
create unique index classes_school_id_id_uidx on public.classes (school_id, id);
create unique index students_school_id_id_uidx on public.students (school_id, id);
create unique index courses_school_id_id_uidx on public.courses (school_id, id);
create unique index teachers_school_id_id_uidx on public.teachers (school_id, id);
create unique index fees_school_id_id_uidx on public.fees (school_id, id);

alter table public.students add constraint students_school_class_fk
  foreign key (school_id, classe_id) references public.classes (school_id, id) on delete restrict;
alter table public.courses add constraint courses_school_class_fk
  foreign key (school_id, classe_id) references public.classes (school_id, id) on delete cascade;
alter table public.courses add constraint courses_school_teacher_fk
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete set null (teacher_id);
alter table public.attendance add constraint attendance_school_student_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;
alter table public.attendance add constraint attendance_school_course_fk
  foreign key (school_id, course_id) references public.courses (school_id, id) on delete cascade;
alter table public.fees add constraint fees_school_class_fk
  foreign key (school_id, classe_id) references public.classes (school_id, id) on delete cascade;
alter table public.payments add constraint payments_school_student_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;
alter table public.payments add constraint payments_school_fee_fk
  foreign key (school_id, fee_id) references public.fees (school_id, id) on delete cascade;
alter table public.teacher_activities add constraint teacher_activities_school_teacher_fk
  foreign key (school_id, teacher_id) references public.teachers (school_id, id);
alter table public.teacher_activities add constraint teacher_activities_school_class_fk
  foreign key (school_id, classe_id) references public.classes (school_id, id) on delete set null (classe_id);
alter table public.teacher_payrolls add constraint teacher_payrolls_school_teacher_fk
  foreign key (school_id, teacher_id) references public.teachers (school_id, id);

-- Class names and teacher email addresses are unique within an establishment,
-- not globally across all customers.
alter table public.classes drop constraint if exists classes_nom_key;
create unique index if not exists classes_school_nom_uidx
  on public.classes (school_id, nom);
drop index if exists public.teachers_email_active_idx;
create unique index teachers_school_email_active_uidx
  on public.teachers (school_id, lower(email), is_demo)
  where email is not null and archived_at is null;

create index if not exists students_school_class_idx on public.students (school_id, classe_id);
create index if not exists courses_school_schedule_idx
  on public.courses (school_id, jour_semaine, heure_debut) where archived_at is null;
create index if not exists attendance_school_date_idx on public.attendance (school_id, scanned_at desc);
create index if not exists fees_school_class_idx on public.fees (school_id, classe_id);
create index if not exists payments_school_student_idx on public.payments (school_id, student_id);
create index if not exists expenses_school_date_idx on public.expenses (school_id, date_depense);
create index if not exists teachers_school_active_idx
  on public.teachers (school_id, nom, prenom) where archived_at is null;

-- Schools and memberships are not public. The Data API grants are explicit because
-- Supabase no longer exposes newly created public tables automatically by default.
alter table public.schools enable row level security;
alter table public.school_memberships enable row level security;
revoke all on public.schools, public.school_memberships from anon, authenticated;
grant select on public.schools, public.school_memberships to authenticated;
grant all on public.schools, public.school_memberships to service_role;

create policy "school members can read their school"
on public.schools for select to authenticated
using (
  (select private.is_platform_admin())
  or id = (select private.current_school_id())
);

create policy "users can read their own membership"
on public.school_memberships for select to authenticated
using (
  (select private.is_platform_admin())
  or user_id = (select auth.uid())
);

-- Tenant isolation. Platform DEV retains cross-school visibility for support;
-- school accounts are restricted to their single active membership.
drop policy if exists "operational access classes" on public.classes;
create policy "school scoped access classes" on public.classes
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational access students" on public.students;
create policy "school scoped access students" on public.students
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational access courses" on public.courses;
create policy "school scoped access courses" on public.courses
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational access attendance" on public.attendance;
create policy "school scoped access attendance" on public.attendance
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1 from public.students s
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
    )
    and exists (
      select 1 from public.courses c
      where c.id = attendance.course_id
        and c.school_id = attendance.school_id
        and c.is_demo is false
    )
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1 from public.students s
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
    )
    and exists (
      select 1 from public.courses c
      where c.id = attendance.course_id
        and c.school_id = attendance.school_id
        and c.is_demo is false
    )
  )
);

drop policy if exists "operational access fees" on public.fees;
create policy "school scoped access fees" on public.fees
for all to authenticated
using (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
)
with check (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
);

drop policy if exists "operational access payments" on public.payments;
create policy "school scoped access payments" on public.payments
for all to authenticated
using (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
)
with check (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
);

drop policy if exists "operational access expenses" on public.expenses;
create policy "school scoped access expenses" on public.expenses
for all to authenticated
using (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
)
with check (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
);

drop policy if exists "operational access teachers" on public.teachers;
create policy "school scoped access teachers" on public.teachers
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational access teacher activities" on public.teacher_activities;
create policy "school scoped access teacher activities" on public.teacher_activities
for all to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational access teacher payrolls" on public.teacher_payrolls;
create policy "school scoped access teacher payrolls" on public.teacher_payrolls
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational roles finalize teacher payrolls" on public.teacher_payrolls;
create policy "school scoped payroll insert" on public.teacher_payrolls
for insert to authenticated
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
  )
);

drop policy if exists "operational roles can read activity summary" on public.audit_logs;
create policy "school scoped activity summary" on public.audit_logs
for select to authenticated
using (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
);

-- Demo school data: synthetic records only, all marked is_demo where that flag exists.
-- No Auth users, passwords, personal photos or contactable email addresses are created.
insert into public.classes (id, school_id, nom, niveau, option, is_demo)
values
  ('20000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '6e A', 'college', null, true),
  ('20000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', '6e B', 'college', null, true),
  ('20000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', '5e A', 'college', null, true),
  ('20000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', '5e B', 'college', null, true),
  ('20000000-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222', '4e A', 'college', null, true),
  ('20000000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', '3e A', 'college', null, true),
  ('20000000-0000-4000-8000-000000000007', '22222222-2222-4222-8222-222222222222', '2nde A', 'lycee', 'Sciences sociales', true),
  ('20000000-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222222', 'Terminale A', 'lycee', 'Sciences sociales', true)
on conflict (id) do nothing;

insert into public.teachers (id, school_id, nom, prenom, email, telephone, hourly_rate_gnf, is_demo)
select
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  (array['Diallo','Bah','Camara','Barry','Sow','Keita','Sylla','Condé','Baldé','Touré','Cissé','Kaba'])[i],
  (array['Aminata','Mamadou','Fatoumata','Ibrahima','Mariama','Alpha','Aissatou','Moussa','Kadiatou','Ousmane','Hawa','Boubacar'])[i],
  'enseignant' || lpad(i::text, 2, '0') || '@horizon-demo.invalid',
  null,
  15000 + (i * 1000),
  true
from generate_series(1, 12) i
on conflict (id) do nothing;

insert into public.students (
  id, school_id, code_qr, nom, prenom, classe_id, email, telephone, is_demo
)
select
  ('40000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  'HORIZON-DEMO-' || lpad(i::text, 4, '0'),
  (array['Diallo','Bah','Camara','Barry','Sow','Keita','Sylla','Condé','Baldé','Touré','Cissé','Kaba'])[(((i - 1) / 12) % 12) + 1],
  (array['Aminata','Mamadou','Fatoumata','Ibrahima','Mariama','Alpha','Aissatou','Moussa','Kadiatou','Ousmane','Hawa','Boubacar'])[((i - 1) % 12) + 1],
  (array[
    '20000000-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000000002'::uuid,
    '20000000-0000-4000-8000-000000000003'::uuid,
    '20000000-0000-4000-8000-000000000004'::uuid,
    '20000000-0000-4000-8000-000000000005'::uuid,
    '20000000-0000-4000-8000-000000000006'::uuid,
    '20000000-0000-4000-8000-000000000007'::uuid,
    '20000000-0000-4000-8000-000000000008'::uuid
  ])[((i - 1) % 8) + 1],
  null,
  null,
  true
from generate_series(1, 120) i
on conflict (id) do nothing;

insert into public.courses (
  id, school_id, nom, classe_id, teacher_id, enseignant, salle,
  jour_semaine, heure_debut, heure_fin, is_demo
)
select
  ('50000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  (array['Mathématiques','Français','Anglais','Histoire-Géographie','Physique-Chimie','SVT','Philosophie','Économie'])[i],
  ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  (array['Aminata Diallo','Mamadou Bah','Fatoumata Camara','Ibrahima Barry','Mariama Sow','Alpha Keita','Aissatou Sylla','Moussa Condé'])[i],
  'Salle ' || i,
  ((i - 1) % 5) + 1,
  time '08:00' + ((i - 1) * interval '30 minutes'),
  time '09:00' + ((i - 1) * interval '30 minutes'),
  true
from generate_series(1, 8) i
on conflict (id) do nothing;

insert into public.attendance (
  id, school_id, student_id, course_id, scanned_at, statut, source, motif
)
select
  ('70000000-0000-4000-8000-' || lpad(row_number() over (order by s.id)::text, 12, '0'))::uuid,
  s.school_id,
  s.id,
  c.id,
  timestamptz '2026-11-27 08:15:00+00',
  case when row_number() over (order by s.id) % 10 = 0 then 'retard' else 'present' end,
  'manual',
  null
from public.students s
join public.courses c
  on c.school_id = s.school_id and c.classe_id = s.classe_id
where s.school_id = '22222222-2222-4222-8222-222222222222'
on conflict (id) do nothing;

insert into public.fees (id, school_id, classe_id, libelle, annee_scolaire, montant_gnf, echeance)
select
  ('60000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'Frais de scolarité - Trimestre 1',
  '2026-2027',
  500000,
  date '2026-12-15'
from generate_series(1, 8) i
on conflict (id) do nothing;

insert into public.payments (id, school_id, student_id, fee_id, montant_gnf, recu_le, note)
select
  ('80000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  s.school_id,
  s.id,
  f.id,
  case when i % 3 = 0 then 250000 else 500000 end,
  date '2026-11-27',
  'Règlement fictif de démonstration'
from generate_series(1, 70) i
join public.students s
  on s.id = ('40000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid
join public.fees f
  on f.school_id = s.school_id and f.classe_id = s.classe_id
where s.school_id = '22222222-2222-4222-8222-222222222222'
on conflict (id) do nothing;

insert into public.expenses (id, school_id, libelle, categorie, montant_gnf, date_depense, note)
values
  ('90000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Fournitures pédagogiques', 'fournitures', 850000, date '2026-11-05', 'Donnée fictive'),
  ('90000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Entretien des salles', 'entretien', 420000, date '2026-11-08', 'Donnée fictive'),
  ('90000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'Électricité', 'energie', 310000, date '2026-11-12', 'Donnée fictive'),
  ('90000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'Transport scolaire', 'transport', 600000, date '2026-11-15', 'Donnée fictive'),
  ('90000000-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222', 'Rémunération du personnel', 'salaires', 2400000, date '2026-11-20', 'Donnée fictive')
on conflict (id) do nothing;

insert into public.teacher_activities (
  id, school_id, teacher_id, activity_date, subject, classe_id, hours,
  note, validated, validated_at, is_demo
)
select
  ('a0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  date '2026-11-27',
  (array['Mathématiques','Français','Anglais','Histoire-Géographie','Physique-Chimie','SVT','Philosophie','Économie','Lecture','Expression écrite','Sciences','Sport']) [i],
  ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  2,
  'Activité fictive de démonstration',
  true,
  timestamptz '2026-11-27 12:00:00+00',
  true
from generate_series(1, 8) i
on conflict (id) do nothing;

insert into public.teacher_payrolls (
  id, school_id, teacher_id, teacher_name, month_start, total_hours,
  hourly_rate_gnf, salary_gnf, is_demo
)
select
  ('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid,
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'Enseignant fictif ' || i,
  date '2026-11-01',
  2,
  15000 + (i * 1000),
  (15000 + (i * 1000)) * 2,
  true
from generate_series(1, 8) i
on conflict (id) do nothing;

commit;

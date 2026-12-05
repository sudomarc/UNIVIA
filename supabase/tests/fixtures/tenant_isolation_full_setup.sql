-- Synthetic baseline reproducing the legacy Supabase Production schema *before*
-- the timestamped migrations are applied. It exists only for the ephemeral
-- PostgreSQL 17 CI services; it never connects to a Supabase project.
--
-- It lets the full ordered migration chain run end to end (including the
-- historical migrations that predate the multi-school foundation) so that the
-- tenant-isolation assertions observe the *real* resulting policies, functions,
-- views and grants instead of string matches in the source files.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

-- Supabase's service_role bypasses RLS; mirror that so the privileged
-- server-side path can be asserted separately from the user path.
alter role service_role bypassrls;

create schema if not exists auth;
create schema if not exists private;
create schema if not exists storage;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  encrypted_password text,
  created_at timestamptz not null default now()
);

-- The JWT claim is the only identity source in the synthetic cluster, so the
-- tenant-RLS assertions can actually observe role and membership changes.
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create or replace function auth.jwt()
returns json language sql stable
as $$ select nullif(current_setting('request.jwt.claim', true), '')::json $$;

create table public.app_user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'dev')),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Historical (pre multi-school) schema of the UNIVIA project.
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  niveau text not null,
  "option" text,
  departement text,
  created_at timestamptz not null default now(),
  constraint classes_nom_key unique (nom)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  code_qr text unique,
  nom text not null,
  prenom text,
  classe_id uuid not null references public.classes(id) on delete cascade,
  email text,
  telephone text,
  photo_url text,
  archived_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  prenom text,
  email text,
  telephone text,
  hourly_rate_gnf integer not null default 0,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  classe_id uuid not null references public.classes(id) on delete cascade,
  teacher_id uuid,
  salle text,
  jour_semaine integer not null check (jour_semaine between 0 and 6),
  heure_debut time not null,
  heure_fin time not null,
  enseignant text,
  archived_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  classe_id uuid references public.classes(id) on delete cascade,
  scanned_at timestamptz not null default now(),
  statut text not null default 'present',
  source text not null default 'scan',
  motif text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.fees (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid not null references public.classes(id) on delete cascade,
  libelle text not null,
  annee_scolaire text not null,
  montant_gnf integer not null check (montant_gnf > 0),
  echeance date,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  fee_id uuid not null references public.fees(id) on delete cascade,
  montant_gnf integer not null check (montant_gnf > 0),
  recu_le date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  libelle text not null,
  categorie text not null check (categorie in (
    'salaires', 'fournitures', 'entretien', 'transport', 'energie', 'loyer', 'autre'
  )),
  montant_gnf integer not null check (montant_gnf > 0),
  date_depense date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create table public.teacher_activities (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null,
  activity_date date not null,
  subject text not null,
  classe_id uuid,
  hours numeric not null check (hours >= 0),
  note text,
  validated boolean not null default false,
  validated_at timestamptz,
  is_demo boolean not null default false
);

create table public.teacher_payrolls (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null,
  teacher_name text not null,
  month_start date not null,
  total_hours numeric not null check (total_hours >= 0),
  hourly_rate_gnf integer not null check (hourly_rate_gnf >= 0),
  salary_gnf integer not null check (salary_gnf >= 0),
  is_demo boolean not null default false
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text,
  action text not null check (action in (
    'INSERT', 'UPDATE', 'DELETE', 'INVITE', 'ROLE_CHANGE',
    'ACCOUNT_DISABLE', 'ACCOUNT_ENABLE', 'PASSWORD_RESET'
  )),
  entity_table text not null,
  entity_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id) on delete cascade,
  name text not null,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function storage.foldername(object_name text)
returns text[] language sql immutable
as $$ select string_to_array(trim(both '/' from object_name), '/') $$;
create function storage.filename(object_name text)
returns text language sql immutable
as $$ select (string_to_array(trim(both '/' from object_name), '/'))[array_length(string_to_array(trim(both '/' from object_name), '/'), 1)] $$;

-- Historical private helpers that the first timestamped migrations expect to
-- already exist (they were created by the legacy migration that runs earlier in
-- the Production history but later in the filename ordering).
create function private.current_app_role()
returns text language sql stable
as $$ select null::text $$;
create function private.has_app_role(required_role text)
returns boolean language sql stable
as $$ select false $$;
create function private.is_operational_user()
returns boolean language sql stable
as $$ select false $$;
create function private.is_platform_admin()
returns boolean language sql stable
as $$ select true $$;
create function private.current_school_id()
returns uuid language sql stable
as $$ select null::uuid $$;
create function private.current_school_role()
returns text language sql stable
as $$ select null::text $$;
create function private.current_teacher_id()
returns uuid language sql stable
as $$ select null::uuid $$;

create function private.audit_row_change()
returns trigger language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Historical (pre multi-school) policies, reproduced from the migration files
-- that predate the multi-school foundation and are not tracked by the Supabase
-- migration history. They are dropped and replaced by the timestamped chain;
-- they exist here so that the drops succeed and the final policy set reflects
-- the real ordered chain.
alter table public.teachers enable row level security;
alter table public.teacher_activities enable row level security;
alter table public.teacher_payrolls enable row level security;

alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.courses enable row level security;
alter table public.attendance enable row level security;
alter table public.fees enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.teacher_activities enable row level security;
alter table public.teacher_payrolls enable row level security;
alter table public.audit_logs enable row level security;
alter table storage.objects enable row level security;

grant select, insert, update, delete on public.classes, public.students,
  public.courses, public.attendance, public.fees, public.payments,
  public.expenses to authenticated;
-- Grant shape observed in Supabase Production for the teacher tables.
grant select, insert, update on public.teachers to authenticated;
grant select, insert, update on public.teacher_activities to authenticated;
grant select, insert on public.teacher_payrolls to authenticated;
-- The audit log exposes only its non-sensitive summary columns.
revoke all on public.audit_logs from public, anon, authenticated;
grant select (id, actor_role, action, entity_table, entity_id, created_at)
  on public.audit_logs to authenticated;
grant select, insert on public.audit_logs to service_role;
grant select, insert, update, delete on storage.objects to authenticated;

drop policy if exists "admin full access classes" on public.classes;
create policy "admin full access classes" on public.classes for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access students" on public.students;
create policy "admin full access students" on public.students for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access courses" on public.courses;
create policy "admin full access courses" on public.courses for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access attendance" on public.attendance;
create policy "admin full access attendance" on public.attendance for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access fees" on public.fees;
create policy "admin full access fees" on public.fees for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access payments" on public.payments;
create policy "admin full access payments" on public.payments for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "admin full access expenses" on public.expenses;
create policy "admin full access expenses" on public.expenses for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "operational access teacher activities" on public.teacher_activities;
create policy "operational access teacher activities" on public.teacher_activities
  for all to authenticated
  using ((select private.is_operational_user())) with check ((select private.is_operational_user()));
drop policy if exists "operational access teacher payrolls" on public.teacher_payrolls;
create policy "operational access teacher payrolls" on public.teacher_payrolls
  for select to authenticated
  using ((select private.is_operational_user()));
drop policy if exists "operational roles finalize teacher payrolls" on public.teacher_payrolls;
create policy "operational roles finalize teacher payrolls" on public.teacher_payrolls
  for insert to authenticated
  with check ((select private.is_operational_user()));
drop policy if exists "dev can read audit log" on public.audit_logs;
create policy "dev can read audit log" on public.audit_logs
  for select to authenticated
  using ((select private.has_app_role('dev')));

drop policy if exists "authenticated read student photos" on storage.objects;
create policy "authenticated read student photos" on storage.objects
  for select to authenticated using (bucket_id = 'students');
drop policy if exists "admin upload student photos" on storage.objects;
create policy "admin upload student photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'students' and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
drop policy if exists "admin update student photos" on storage.objects;
create policy "admin update student photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'students' and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check (bucket_id = 'students' and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
drop policy if exists "admin delete student photos" on storage.objects;
create policy "admin delete student photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'students' and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
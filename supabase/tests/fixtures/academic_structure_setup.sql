-- Synthetic prerequisite schema for the generic academic structure and student
-- identifier lifecycle migrations. CI only: no Supabase connection, no real data.
create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end
$$;

create schema if not exists auth;
create schema if not exists private;

create table auth.users (id uuid primary key);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

-- Minimal historical tenant schema. The real repository has more columns; only
-- the columns used by the migrations under test are reproduced here.
create table public.schools (
  id uuid primary key,
  slug text not null unique,
  is_demo boolean not null default false
);

create table public.teachers (
  id uuid primary key,
  school_id uuid not null references public.schools(id),
  nom text not null,
  prenom text,
  unique (school_id, id)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id),
  nom text not null,
  prenom text,
  code_qr text,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, id)
);

create table public.classes (id uuid primary key);

-- Tenant helpers are settings-driven so RLS can be exercised in one session.
create or replace function private.is_platform_admin()
returns boolean language sql stable
as $$ select coalesce(current_setting('univia.platform_admin', true), 'off') = 'on' $$;

create or replace function private.current_school_id()
returns uuid language sql stable
as $$ select nullif(current_setting('univia.current_school_id', true), '')::uuid $$;

create or replace function private.current_school_role()
returns text language sql stable
as $$ select nullif(current_setting('univia.current_school_role', true), '') $$;

create or replace function private.current_teacher_id()
returns uuid language sql stable
as $$ select nullif(current_setting('univia.current_teacher_id', true), '')::uuid $$;

create or replace function private.current_app_role()
returns text language sql stable
as $$ select nullif(current_setting('univia.current_app_role', true), '') $$;

create or replace function private.audit_row_change()
returns trigger language plpgsql
as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

grant usage on schema public, private, auth to anon, authenticated, service_role;
grant select, insert, update on public.students to authenticated;

insert into public.schools (id, slug) values
  ('10000000-0000-0000-0000-000000000001', 'school-a'),
  ('10000000-0000-0000-0000-000000000002', 'school-b');

insert into public.teachers (id, school_id, nom, prenom) values
  ('40000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', 'Diallo', 'Aminata');

-- Legacy rows predate the matricule migration and must remain untouched until an
-- explicit, authorized backfill.
insert into public.students (id, school_id, nom, code_qr) values
  ('20000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', 'Legacy student', 'LEGACY-QR-OPAQUE');

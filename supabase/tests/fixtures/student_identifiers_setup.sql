-- Synthetic fixture for permanent student identifiers; CI only.
create schema auth;
create schema private;

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;

create table public.schools (
  id uuid primary key,
  slug text not null unique
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id),
  nom text not null,
  code_qr text not null unique,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

insert into public.schools (id, slug) values
 ('10000000-0000-0000-0000-000000000001', 'school-a'),
 ('10000000-0000-0000-0000-000000000002', 'school-b');

-- Existing records intentionally predate the matricule migration.
insert into public.students (id, school_id, nom, code_qr) values
 ('20000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001', 'Legacy student', 'LEGACY-QR-OPAQUE');

grant usage on schema public to authenticated;
grant select, insert, update on public.students to authenticated;

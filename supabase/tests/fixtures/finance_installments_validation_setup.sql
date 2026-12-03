-- Synthetic finance-feature fixture. CI-only: never point this at a remote DB.
create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end
$$;

create schema auth;
create schema private;

create table auth.users (id uuid primary key);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role()
returns text language sql stable
as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;

create table public.schools (id uuid primary key, name text not null);
create table public.students (
  id uuid primary key,
  school_id uuid not null references public.schools(id),
  unique (school_id, id)
);
create table public.fees (
  id uuid primary key,
  school_id uuid not null references public.schools(id),
  unique (school_id, id)
);
create table public.academic_years (
  id uuid primary key,
  school_id uuid not null references public.schools(id),
  unique (school_id, id)
);
create table public.app_user_roles (user_id uuid not null, role text not null);
create table public.school_memberships (
  user_id uuid not null,
  school_id uuid not null references public.schools(id),
  status text not null,
  role text not null
);

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid()) and r.role = 'dev'
  )
$$;

create or replace function private.current_school_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select m.school_id from public.school_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
  limit 1
$$;

create or replace function private.current_school_role()
returns text language sql stable security definer set search_path = ''
as $$
  select m.role from public.school_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
  limit 1
$$;

create or replace function private.audit_row_change()
returns trigger language plpgsql
as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id),
  student_id uuid not null references public.students(id),
  fee_id uuid not null references public.fees(id),
  montant_gnf integer not null check (montant_gnf > 0),
  recu_le date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);
alter table public.payments enable row level security;
grant usage on schema public, auth, private to authenticated, service_role;
grant execute on function auth.uid() to authenticated, service_role;
grant execute on function auth.role() to authenticated, service_role;
grant execute on function private.is_platform_admin() to authenticated, service_role;
grant execute on function private.current_school_id() to authenticated, service_role;
grant execute on function private.current_school_role() to authenticated, service_role;
grant select, insert, update, delete on public.payments to authenticated;
grant all on public.payments to service_role;

create policy "finance roles manage payments" on public.payments
for all to authenticated
using (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
)
with check (
  (select private.is_platform_admin())
  or school_id = (select private.current_school_id())
);

insert into public.schools (id, name) values
  ('10000000-0000-0000-0000-000000000001', 'Synthetic School A'),
  ('10000000-0000-0000-0000-000000000002', 'Synthetic School B');

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'), -- dev
  ('00000000-0000-0000-0000-000000000002'), -- director A
  ('00000000-0000-0000-0000-000000000003'), -- admin A
  ('00000000-0000-0000-0000-000000000004'), -- accountant A
  ('00000000-0000-0000-0000-000000000005'), -- accountant B
  ('00000000-0000-0000-0000-000000000006'); -- registrar A

insert into public.app_user_roles (user_id, role)
values ('00000000-0000-0000-0000-000000000001', 'dev');

insert into public.school_memberships (user_id, school_id, status, role) values
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'admin'),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'accountant'),
  ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'active', 'accountant'),
  ('00000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'active', 'registrar');

insert into public.students (id, school_id) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002');

insert into public.fees (id, school_id) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002');

insert into public.academic_years (id, school_id) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002');

-- Historic payments intentionally predate the status column.
insert into public.payments (id, school_id, student_id, fee_id, montant_gnf)
values (
  '50000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  '30000000-0000-0000-0000-000000000001',
  100
);

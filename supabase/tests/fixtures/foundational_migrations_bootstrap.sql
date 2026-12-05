-- Synthetic dependencies required to execute the two foundational migrations in CI.
-- This fixture is isolated to an ephemeral PostgreSQL 17 service; it never connects to Supabase.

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

create schema auth;
create schema private;
create schema storage;

create table auth.users (id uuid primary key);
-- The JWT claim is the only identity source in the synthetic cluster, so the
-- tenant-RLS assertions can actually observe role and membership changes.
create function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.schools (id uuid primary key, status text not null default 'active');

-- Tenancy tables required by the tenant isolation migrations
-- (20261130011800_block_platform_dev_tenant_rls_bypass.sql and later).
create table if not exists public.app_user_roles (
  user_id uuid not null,
  role text not null
);
create table if not exists public.school_memberships (
  user_id uuid not null,
  school_id uuid not null,
  status text not null,
  role text not null,
  teacher_id uuid
);
create table public.teachers (
  id uuid primary key,
  school_id uuid not null,
  unique (school_id, id)
);
create table public.students (
  id uuid primary key,
  school_id uuid not null,
  unique (school_id, id)
);
create table public.classes (id uuid primary key);

create function private.is_platform_admin()
returns boolean language sql stable
as $$ select false $$;
create function private.current_school_id()
returns uuid language sql stable
as $$ select null::uuid $$;
create function private.current_school_role()
returns text language sql stable
as $$ select null::text $$;
create function private.current_app_role()
returns text language sql stable
as $$ select null::text $$;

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

create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null
);
create function storage.foldername(object_name text)
returns text[] language sql immutable
as $$ select string_to_array(trim(both '/' from object_name), '/') $$;

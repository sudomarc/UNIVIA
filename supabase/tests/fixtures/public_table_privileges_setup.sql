-- Synthetic PostgreSQL fixture for the public table ACL migration.
-- This file is used only by CI against an ephemeral PostgreSQL service.
DO $$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE public.attendance (id bigint primary key);
CREATE TABLE public.classes (id bigint primary key);
CREATE TABLE public.courses (id bigint primary key);
CREATE TABLE public.expenses (id bigint primary key);
CREATE TABLE public.fees (id bigint primary key);
CREATE TABLE public.payments (id bigint primary key);
CREATE TABLE public.students (id bigint primary key);

-- Model the over-granted state observed before the corrective migration.
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- Model existing permissive defaults. The migration must revoke client-role
-- defaults without changing service_role defaults.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO anon, authenticated, service_role;

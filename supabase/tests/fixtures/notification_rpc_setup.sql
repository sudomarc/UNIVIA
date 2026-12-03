-- Synthetic PostgreSQL fixture for notification RPC authorization.
-- Used only by CI against an ephemeral PostgreSQL service.
CREATE SCHEMA auth;
CREATE SCHEMA private;

DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.schools (id uuid PRIMARY KEY, slug text NOT NULL UNIQUE);
CREATE TABLE public.app_user_roles (user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

INSERT INTO public.schools (id, slug) VALUES
  ('10000000-0000-0000-0000-000000000001', 'school-a'),
  ('10000000-0000-0000-0000-000000000002', 'school-b');
INSERT INTO auth.users (id) VALUES
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003');
INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');
INSERT INTO public.school_memberships (user_id, school_id, status, role)
VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'active', 'admin');

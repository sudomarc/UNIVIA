-- Synthetic PostgreSQL fixture for the platform DEV tenant-RLS migration.
-- Used only by CI against an ephemeral PostgreSQL service.
CREATE SCHEMA auth;
CREATE SCHEMA private;

CREATE TABLE public.app_user_roles (
  user_id uuid NOT NULL,
  role text NOT NULL
);
CREATE TABLE public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- A pre-migration implementation that grants the platform DEV bypass.
CREATE OR REPLACE FUNCTION private.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_user_roles r
    WHERE r.user_id = (SELECT auth.uid())
      AND r.role = 'dev'
  )
$$;

INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id)
VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'active', 'registrar', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 'active', 'teacher', '20000000-0000-0000-0000-000000000003');

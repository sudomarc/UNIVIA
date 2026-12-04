DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;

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


-- Minimal synthetic business data used to exercise PostgreSQL RLS itself.
CREATE TABLE public.tenant_rls_probe (
  id uuid primary key,
  school_id uuid not null,
  payload text not null
);
INSERT INTO public.tenant_rls_probe (id, school_id, payload) VALUES
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-0000-0000-000000000001', 'school one'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-0000-0000-000000000002', 'school two'),
  ('30000000-0000-4000-8000-000000000003', '10000000-0000-0000-0000-000000000003', 'school three');
ALTER TABLE public.tenant_rls_probe ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_rls_probe TO authenticated;

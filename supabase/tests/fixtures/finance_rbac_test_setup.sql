-- Synthetic PostgreSQL fixture for new finance RBAC tests.
-- Tests payment_methods, installments, student_credits, scholarships, overdue_alerts.
-- Used only by CI against an ephemeral PostgreSQL service.

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);

CREATE TABLE IF NOT EXISTS public.app_user_roles (
  user_id uuid NOT NULL,
  role text NOT NULL
);

-- Schools for testing
CREATE TABLE IF NOT EXISTS public.schools (
  id uuid primary key,
  name text not null,
  slug text not null unique,
  status text not null default 'active',
  is_demo boolean not null default false
);

INSERT INTO public.schools (id, name, slug, status, is_demo) VALUES
  ('10000000-0000-0000-0000-000000000001', 'School Alpha', 'school-alpha', 'active', false),
  ('10000000-0000-0000-0000-000000000002', 'School Beta', 'school-beta', 'active', false)
ON CONFLICT DO NOTHING;

-- Insert test schools, memberships and roles
-- school_alpha: dev (user 1), director (user 2), accountant (user 4)
-- school_beta: dev (user 1), director (user 6), accountant (user 8)

INSERT INTO public.app_user_roles (user_id, role) VALUES
  ('00000000-0000-0000-0000-000000000001', 'dev'),
  ('00000000-0000-0000-0000-000000000002', 'admin'),
  ('00000000-0000-0000-0000-000000000003', 'admin'),
  ('00000000-0000-0000-0000-000000000004', 'accountant'),
  ('00000000-0000-0000-0000-000000000005', 'accountant'),
  ('00000000-0000-0000-0000-000000000006', 'admin'),
  ('00000000-0000-0000-0000-000000000007', 'director'),
  ('00000000-0000-0000-0000-000000000008', 'accountant');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id) VALUES
  -- School Alpha members
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'dev', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  -- School Beta members
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'dev', NULL),
  ('00000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000002', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL);

-- payment_methods are created by the migration and seeded after it runs.

-- Create minimal fees for installments test
INSERT INTO public.fees (school_id, classe_id, libelle, annee_scolaire, montant_gnf) VALUES
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Scolarité Trimestre 1', '2026-2027', 500000)
ON CONFLICT DO NOTHING;

-- ============================================================================
-- AUTH FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION private.current_school_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.school_id FROM public.school_memberships m
  WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.current_school_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.role FROM public.school_memberships m
  WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;

-- Enable RLS on all tables used by tests
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overdue_alerts ENABLE ROW LEVEL SECURITY;

-- Revoke default grants, apply explicit ones
REVOKE ALL ON public.payment_methods, public.installments, public.student_credits,
     public.scholarships, public.overdue_alerts FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.installments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.student_credits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scholarships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.overdue_alerts TO authenticated;
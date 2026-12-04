-- Synthetic PostgreSQL fixture for new finance RBAC tests.
-- Tests payment_methods, installments, student_credits, scholarships, overdue_alerts.
-- Used only by CI against an ephemeral PostgreSQL service.

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$roles$;

CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);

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

-- Legacy finance tables required before the finance RBAC and installments migrations.
CREATE TABLE IF NOT EXISTS public.students (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES public.schools(id),
  UNIQUE (school_id, id)
);
CREATE TABLE IF NOT EXISTS public.fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  classe_id uuid,
  libelle text NOT NULL,
  annee_scolaire text,
  montant_gnf integer NOT NULL CHECK (montant_gnf > 0),
  echeance date
);
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  student_id uuid NOT NULL REFERENCES public.students(id),
  fee_id uuid NOT NULL REFERENCES public.fees(id),
  montant_gnf integer NOT NULL CHECK (montant_gnf > 0),
  recu_le date NOT NULL DEFAULT CURRENT_DATE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  libelle text NOT NULL,
  categorie text,
  montant_gnf integer NOT NULL CHECK (montant_gnf > 0),
  date_depense date NOT NULL DEFAULT CURRENT_DATE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- These legacy tables already have RLS in the application schema.
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

INSERT INTO auth.users (id) VALUES
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004'),
  ('00000000-0000-0000-0000-000000000005'),
  ('00000000-0000-0000-0000-000000000006'),
  ('00000000-0000-0000-0000-000000000007'),
  ('00000000-0000-0000-0000-000000000008')
ON CONFLICT DO NOTHING;

INSERT INTO public.students (id, school_id) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002')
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
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'dev', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'active', 'registrar', NULL),
  ('00000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', 'active', 'teacher', NULL),
  ('00000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL)
ON CONFLICT DO NOTHING;

-- payment_methods are created by the migration and seeded after it runs.

-- Seed a minimal legacy fee row used by installment foreign keys.
INSERT INTO public.fees (id, school_id, classe_id, libelle, annee_scolaire, montant_gnf) VALUES
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Scolarité Trimestre 1', '2026-2027', 500000),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Scolarité Trimestre 1', '2026-2027', 500000)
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

-- RLS, grants and policies for feature tables are installed by the migrations
-- under test. The pre-migration fixture must not touch those tables.

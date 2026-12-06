-- Synthetic PostgreSQL fixture for new finance RBAC tests.
-- Tests payment_methods, installments, student_credits, scholarships, overdue_alerts.
-- Used only by CI against an ephemeral PostgreSQL service.
--
-- Responsibilities of this file: create the synthetic role/schema set, the base
-- tables the applied migrations depend on (payments, expenses, fees, students,
-- auth.users, school_memberships, app_user_roles), the tenant helper functions
-- and the tenant/role seed data. Tables and policies created by the migrations
-- themselves (payment_methods, installments, student_credits, scholarships,
-- overdue_alerts) are intentionally absent here: they must be created by
-- supabase/migrations/20261215000000_finance_installments_payment_methods.sql
-- after this fixture runs. Seeding of those tables lives in
-- finance_rbac_test_assertions.sql, which runs after the migrations.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon nologin; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated nologin; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role nologin; END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.app_user_roles (
  user_id uuid NOT NULL,
  role text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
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

-- ============================================================================
-- BASE TABLES THE APPLIED MIGRATIONS DEPEND ON
-- ============================================================================

CREATE TABLE IF NOT EXISTS auth.users (id uuid primary key);

-- Every synthetic school member must also exist in Auth because finance rows
-- retain the actor through auth.users foreign keys.
INSERT INTO auth.users (id) VALUES
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004'),
  ('00000000-0000-0000-0000-000000000005'),
  ('00000000-0000-0000-0000-000000000006'),
  ('00000000-0000-0000-0000-000000000007'),
  ('00000000-0000-0000-0000-000000000008'),
  ('00000000-0000-0000-0000-000000000009')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.classes (id uuid primary key);

CREATE TABLE IF NOT EXISTS public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null
);

CREATE TABLE IF NOT EXISTS public.fees (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  classe_id uuid not null references public.classes(id) on delete cascade,
  libelle text not null,
  annee_scolaire text not null,
  montant_gnf integer not null check (montant_gnf > 0),
  echeance date,
  created_at timestamptz not null default now()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  student_id uuid not null references public.students(id) on delete cascade,
  fee_id uuid references public.fees(id) on delete set null,
  montant_gnf numeric(12,2) not null,
  created_at timestamptz not null default now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  amount numeric(12,2) not null,
  created_at timestamptz not null default now()
);

-- Insert test schools, memberships and roles
-- school_alpha: dev (user 1), admin (user 2), accountant (user 3), registrar (user 4), teacher (user 5)
-- school_beta: admin (user 6), director (user 7), accountant (user 8)

INSERT INTO public.app_user_roles (user_id, role) VALUES
  ('00000000-0000-0000-0000-000000000001', 'dev'),
  ('00000000-0000-0000-0000-000000000002', 'admin'),
  ('00000000-0000-0000-0000-000000000003', 'accountant'),
  ('00000000-0000-0000-0000-000000000004', 'registrar'),
  ('00000000-0000-0000-0000-000000000005', 'teacher'),
  ('00000000-0000-0000-0000-000000000006', 'admin'),
  ('00000000-0000-0000-0000-000000000007', 'director'),
  ('00000000-0000-0000-0000-000000000008', 'accountant');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id) VALUES
  -- School Alpha members
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'dev', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'registrar', NULL),
  ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'active', 'teacher', NULL),
  -- School Beta members
  ('00000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000002', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL),
  -- School Alpha director (distinct from the admin role).
  ('00000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL);

-- Synthetic academic + finance seed rows
INSERT INTO public.classes (id) VALUES
  ('20000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO public.students (id, school_id) VALUES
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

-- Create minimal fees for installments test
INSERT INTO public.fees (school_id, classe_id, libelle, annee_scolaire, montant_gnf) VALUES
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Scolarité Trimestre 1', '2026-2027', 500000),
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Scolarité Trimestre 1', '2026-2027', 700000)
ON CONFLICT DO NOTHING;

INSERT INTO public.payments (id, school_id, student_id, fee_id, montant_gnf) VALUES
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '30000000-0000-0000-0000-000000000001',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000001' LIMIT 1), 250000),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002',
   '30000000-0000-0000-0000-000000000002',
   (SELECT id FROM public.fees WHERE school_id = '10000000-0000-0000-0000-000000000002' LIMIT 1), 700000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.expenses (school_id, amount) VALUES
  ('10000000-0000-0000-0000-000000000001', 50000),
  ('10000000-0000-0000-0000-000000000002', 75000)
ON CONFLICT DO NOTHING;

-- ============================================================================
-- AUTH FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION private.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_user_roles r
    WHERE r.user_id = (SELECT auth.uid()) AND r.role = 'dev'
  )
$$;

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

GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;

-- Enable RLS on the base finance tables; the applied migrations install the
-- authoritative policies for payments and expenses.
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- Legacy permissive policies intentionally model the vulnerable pre-migration
-- state on payments/expenses; 20261210000000_finance_accountant_only_rls.sql
-- drops them and installs the accountant-only policy.
CREATE POLICY "admin full access payments" ON public.payments FOR ALL TO authenticated
  USING ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()))
  WITH CHECK ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()));
CREATE POLICY "finance roles manage payments" ON public.payments FOR ALL TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'))
  WITH CHECK (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));
CREATE POLICY "admin full access expenses" ON public.expenses FOR ALL TO authenticated
  USING ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()))
  WITH CHECK ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()));
CREATE POLICY "finance roles manage expenses" ON public.expenses FOR ALL TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'))
  WITH CHECK (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));

-- Revoke default grants, apply explicit ones
REVOKE ALL ON public.payments, public.expenses FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expenses TO authenticated;
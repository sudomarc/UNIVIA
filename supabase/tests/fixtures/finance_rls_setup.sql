-- Synthetic PostgreSQL fixture for accountant-only student finance RLS.
-- Used exclusively by CI against an ephemeral PostgreSQL service.
CREATE SCHEMA auth;
CREATE SCHEMA private;

DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE public.app_user_roles (user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);
CREATE TABLE public.payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  montant_gnf bigint NOT NULL
);
CREATE TABLE public.expenses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id uuid NOT NULL,
  montant_gnf bigint NOT NULL
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION private.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_user_roles r
    WHERE r.user_id = (SELECT auth.uid()) AND r.role = 'dev'
  )
$$;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- Reproduce the known permissive legacy policies; the corrective migration
-- must replace these rather than merely add a restrictive-looking policy.
CREATE POLICY "admin full access payments" ON public.payments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "operational access payments" ON public.payments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "school scoped access payments" ON public.payments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "finance roles read payments" ON public.payments
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "finance roles manage payments" ON public.payments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "admin full access expenses" ON public.expenses
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "operational access expenses" ON public.expenses
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "school scoped access expenses" ON public.expenses
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "finance roles read expenses" ON public.expenses
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "finance roles manage expenses" ON public.expenses
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id)
VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director', NULL),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'active', 'admin', NULL),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', 'active', 'accountant', NULL),
  ('00000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'active', 'registrar', NULL),
  ('00000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', 'active', 'teacher', '20000000-0000-0000-0000-000000000007');

INSERT INTO public.payments (school_id, student_id, montant_gnf)
VALUES
  ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 100000),
  ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 200000);

INSERT INTO public.expenses (school_id, montant_gnf)
VALUES
  ('10000000-0000-0000-0000-000000000001', 50000),
  ('10000000-0000-0000-0000-000000000002', 70000);

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments, public.expenses TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Synthetic finance RLS fixture. CI-only; never run against a remote database.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
END
$$;

CREATE SCHEMA auth;
CREATE SCHEMA private;

CREATE TABLE public.app_user_roles (user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL
);
CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL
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

CREATE OR REPLACE FUNCTION private.current_school_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.school_id FROM public.school_memberships m
  WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.current_school_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.role FROM public.school_memberships m
  WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.current_teacher_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.teacher_id FROM public.school_memberships m
  WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' AND m.role = 'teacher' LIMIT 1
$$;

INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');

INSERT INTO public.school_memberships (user_id, school_id, status, role, teacher_id) VALUES
('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active','director',NULL),
('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','active','director',NULL),
('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','active','admin',NULL),
('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','active','accountant',NULL),
('00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001','active','registrar',NULL),
('00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','active','teacher','20000000-0000-0000-0000-000000000006'),
('00000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000002','active','accountant',NULL);

INSERT INTO public.payments (school_id, student_id, amount) VALUES
('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',100000),
('10000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',200000);
INSERT INTO public.expenses (school_id, amount) VALUES
('10000000-0000-0000-0000-000000000001',50000),
('10000000-0000-0000-0000-000000000002',75000);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments, public.expenses TO authenticated;

-- Legacy permissive policies intentionally model the vulnerable pre-migration state.
CREATE POLICY "admin full access payments" ON public.payments FOR ALL TO authenticated
  USING ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()))
  WITH CHECK ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()));
CREATE POLICY "operational access payments" ON public.payments FOR SELECT TO authenticated
  USING ((SELECT private.current_school_role()) IN ('director','admin','accountant'));
CREATE POLICY "school scoped access payments" ON public.payments FOR SELECT TO authenticated
  USING (school_id = (SELECT private.current_school_id()));
CREATE POLICY "finance roles read payments" ON public.payments FOR SELECT TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));
CREATE POLICY "finance roles manage payments" ON public.payments FOR ALL TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'))
  WITH CHECK (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));

CREATE POLICY "admin full access expenses" ON public.expenses FOR ALL TO authenticated
  USING ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()))
  WITH CHECK ((SELECT private.is_platform_admin()) OR school_id = (SELECT private.current_school_id()));
CREATE POLICY "operational access expenses" ON public.expenses FOR SELECT TO authenticated
  USING ((SELECT private.current_school_role()) IN ('director','admin','accountant'));
CREATE POLICY "school scoped access expenses" ON public.expenses FOR SELECT TO authenticated
  USING (school_id = (SELECT private.current_school_id()));
CREATE POLICY "finance roles read expenses" ON public.expenses FOR SELECT TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));
CREATE POLICY "finance roles manage expenses" ON public.expenses FOR ALL TO authenticated
  USING (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'))
  WITH CHECK (school_id = (SELECT private.current_school_id()) AND (SELECT private.current_school_role()) IN ('director','admin','accountant'));

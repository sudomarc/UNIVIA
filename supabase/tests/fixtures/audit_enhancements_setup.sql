-- Synthetic PostgreSQL fixture for audit enhancement migration.
-- This fixture is used only by CI against an ephemeral PostgreSQL service.
CREATE SCHEMA auth;
CREATE SCHEMA private;

DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE public.schools (id uuid PRIMARY KEY, slug text NOT NULL UNIQUE);
CREATE TABLE public.app_user_roles (user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE public.school_memberships (
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  status text NOT NULL,
  role text NOT NULL,
  teacher_id uuid
);
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_role text,
  action text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION private.current_app_role()
RETURNS text LANGUAGE sql STABLE
AS $$ SELECT NULL::text $$;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT SELECT ON public.audit_logs TO service_role;

CREATE POLICY "operational roles can read activity summary" ON public.audit_logs
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "school scoped activity summary" ON public.audit_logs
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "school leadership read audit" ON public.audit_logs
  FOR SELECT TO authenticated USING (true);

INSERT INTO public.schools (id, slug) VALUES
  ('10000000-0000-0000-0000-000000000001', 'school-a'),
  ('10000000-0000-0000-0000-000000000002', 'school-b');
INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');
INSERT INTO public.school_memberships (user_id, school_id, status, role)
VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'active', 'admin');

INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_table, entity_id, old_data, new_data, school_id)
VALUES
  ('00000000-0000-0000-0000-000000000002', 'director', 'UPDATE', 'students', '30000000-0000-0000-0000-000000000001', '{"private":"school-a"}', '{"private":"school-a-new"}', '10000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000003', 'admin', 'UPDATE', 'students', '30000000-0000-0000-0000-000000000002', '{"private":"school-b"}', '{"private":"school-b-new"}', '10000000-0000-0000-0000-000000000002');

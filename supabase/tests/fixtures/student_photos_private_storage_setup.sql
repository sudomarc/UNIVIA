-- Synthetic PostgreSQL fixture for private student photo Storage policies.
-- No real student image or Production object is copied into this database.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END;
$$;

CREATE SCHEMA IF NOT EXISTS storage;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  owner uuid,
  public boolean NOT NULL DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL REFERENCES storage.buckets(id),
  name text NOT NULL,
  owner uuid,
  owner_id uuid,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket_id, name)
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION storage.foldername(object_name text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$ SELECT string_to_array(object_name, '/') $$;

CREATE TABLE public.schools (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  is_demo boolean NOT NULL DEFAULT false
);

CREATE TABLE public.students (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES public.schools(id),
  nom text NOT NULL,
  photo_url text,
  UNIQUE (school_id, id)
);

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
AS $$ SELECT null::uuid $$;

CREATE OR REPLACE FUNCTION private.current_school_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT null::text $$;

CREATE OR REPLACE FUNCTION private.current_teacher_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT null::uuid $$;

GRANT USAGE ON SCHEMA public, private, auth, storage TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_teacher_id() TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
GRANT SELECT ON storage.buckets TO authenticated;

-- Model the legacy public upload policy so the corrective migration must
-- remove it before the old bucket can be considered safe.
CREATE POLICY "admin upload student photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'students');

INSERT INTO public.schools (id, slug) VALUES
  ('10000000-0000-0000-0000-000000000001', 'school-a'),
  ('10000000-0000-0000-0000-000000000002', 'school-b');

INSERT INTO public.app_user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev');

INSERT INTO public.school_memberships (user_id, school_id, status, role) VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'active', 'director'),
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'active', 'teacher'),
  ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'active', 'accountant');

-- The legacy bucket is deliberately empty. photo_url values below are local
-- root-relative assets, not Storage object URLs; the migration must preserve them.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('students', 'students', true, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp']);

INSERT INTO public.students (id, school_id, nom, photo_url) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Legacy Student A', '/students/verifycheck-student-boy.png'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Legacy Student B', '/students/verifycheck-student-girl.png');

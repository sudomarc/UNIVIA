-- Behavioral assertions for the platform DEV tenant-RLS migration.
-- Run only against the synthetic CI fixture after applying the migration.
DO $$
DECLARE
  dev_school uuid;
  dev_role text;
  dev_teacher uuid;
  member_school uuid;
  member_role text;
  teacher_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);

  IF private.is_platform_admin() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'platform_dev_must_not_be_rls_admin';
  END IF;

  SELECT private.current_school_id(), private.current_school_role(), private.current_teacher_id()
    INTO dev_school, dev_role, dev_teacher;
  IF dev_school IS NOT NULL OR dev_role IS NOT NULL OR dev_teacher IS NOT NULL THEN
    RAISE EXCEPTION 'platform_dev_must_not_resolve_school_membership';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  SELECT private.current_school_id(), private.current_school_role()
    INTO member_school, member_role;
  IF member_school IS DISTINCT FROM '10000000-0000-0000-0000-000000000002'::uuid
     OR member_role IS DISTINCT FROM 'registrar' THEN
    RAISE EXCEPTION 'ordinary_school_member_access_must_be_preserved';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
  SELECT private.current_school_id(), private.current_school_role(), private.current_teacher_id()
    INTO member_school, member_role, teacher_id;
  IF member_school IS DISTINCT FROM '10000000-0000-0000-0000-000000000003'::uuid
     OR member_role IS DISTINCT FROM 'teacher'
     OR teacher_id IS DISTINCT FROM '20000000-0000-0000-0000-000000000003'::uuid THEN
    RAISE EXCEPTION 'teacher_membership_context_must_be_preserved';
  END IF;
END;
$$;

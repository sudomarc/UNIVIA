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

-- Exercise real PostgreSQL row filtering and writes through a policy using
-- the same tenant resolver consumed by application RLS policies.
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_school_role() TO authenticated;
CREATE POLICY tenant_rls_probe_select ON public.tenant_rls_probe
  FOR SELECT TO authenticated
  USING (school_id = (SELECT private.current_school_id()));
CREATE POLICY tenant_rls_probe_insert ON public.tenant_rls_probe
  FOR INSERT TO authenticated
  WITH CHECK (school_id = (SELECT private.current_school_id()));
CREATE POLICY tenant_rls_probe_update ON public.tenant_rls_probe
  FOR UPDATE TO authenticated
  USING (school_id = (SELECT private.current_school_id()))
  WITH CHECK (school_id = (SELECT private.current_school_id()));
CREATE POLICY tenant_rls_probe_delete ON public.tenant_rls_probe
  FOR DELETE TO authenticated
  USING (school_id = (SELECT private.current_school_id()));

SET ROLE authenticated;
DO $$
DECLARE
  visible_count integer;
  affected integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
  SELECT count(*) INTO visible_count FROM public.tenant_rls_probe;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'platform_dev_can_read_tenant_business_rows';
  END IF;
  UPDATE public.tenant_rls_probe SET payload = 'dev write' ;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'platform_dev_can_update_tenant_business_rows';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  SELECT count(*) INTO visible_count FROM public.tenant_rls_probe;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'school_member_must_read_only_own_tenant_rows';
  END IF;
  UPDATE public.tenant_rls_probe SET payload = 'school two updated';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN
    RAISE EXCEPTION 'school_member_must_update_only_own_tenant_rows';
  END IF;
END
$$;
RESET ROLE;

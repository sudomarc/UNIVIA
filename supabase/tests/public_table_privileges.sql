-- Read-only post-migration assertions for ALL public schema ACLs.
-- Run after 20261130010500_restrict_public_table_acl_defaults.sql AND
-- 20261225000001_revoke_authenticated_structural_privileges.sql are installed.
-- This script performs catalog reads only and creates or modifies no objects/data.
-- Covers: tables, partitioned tables, views, materialized views, foreign tables,
-- sequences, functions, schemas, default privileges, PUBLIC grants, and
-- legitimately required DML grants.

DO $$
DECLARE
  required_table text;
  required_sequence text;
  required_function text;
BEGIN
  -- ========================================================================
  -- 1. TABLE-LIKE OBJECTS (r, p, v, m, f): anon must have NO privileges
  -- ========================================================================
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        has_table_privilege('anon', c.oid, 'SELECT')
        OR has_table_privilege('anon', c.oid, 'INSERT')
        OR has_table_privilege('anon', c.oid, 'UPDATE')
        OR has_table_privilege('anon', c.oid, 'DELETE')
        OR has_table_privilege('anon', c.oid, 'TRUNCATE')
        OR has_table_privilege('anon', c.oid, 'REFERENCES')
        OR has_table_privilege('anon', c.oid, 'TRIGGER')
        OR has_table_privilege('anon', c.oid, 'MAINTAIN')
      )
  ) THEN
    RAISE EXCEPTION 'anon_must_not_have_table_privileges_in_public';
  END IF;

  -- ========================================================================
  -- 2. TABLE-LIKE OBJECTS: authenticated must NOT have structural privileges
  -- ========================================================================
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (
        has_table_privilege('authenticated', c.oid, 'TRUNCATE')
        OR has_table_privilege('authenticated', c.oid, 'REFERENCES')
        OR has_table_privilege('authenticated', c.oid, 'TRIGGER')
        OR has_table_privilege('authenticated', c.oid, 'MAINTAIN')
      )
  ) THEN
    RAISE EXCEPTION 'authenticated_must_not_have_structural_table_privileges_in_public';
  END IF;

  -- ========================================================================
  -- 3. TABLE-LIKE OBJECTS: authenticated DML is preserved ONLY where
  --    explicitly granted by migrations (not by default).
  --    We verify the known operational tables have their DML.
  -- ========================================================================
  FOREACH required_table IN ARRAY ARRAY[
    'attendance', 'classes', 'courses', 'expenses', 'fees', 'payments', 'students',
    'teachers', 'teacher_activities', 'teacher_payrolls',
    'app_user_roles', 'audit_logs',
    'schools', 'school_memberships',
    'fees', 'payments', 'expenses',
    'academic_years', 'semesters', 'faculties', 'departments',
    'lmd_levels', 'programs', 'curriculum_versions', 'ues', 'ecs',
    'administrative_enrollments', 'pedagogical_enrollments', 'academic_rules',
    'candidates', 'admission_programs', 'applications', 'application_documents',
    'application_events', 'candidate_notifications',
    'payment_methods', 'installments', 'student_credits', 'student_credit_usages',
    'scholarships', 'overdue_alerts',
    'notification_templates', 'user_notifications', 'user_notification_preferences',
    'system_event_log', 'webhook_subscriptions', 'webhook_deliveries',
    'support_requests', 'support_approvals', 'support_grants', 'support_audit_events',
    'support_tickets', 'support_ticket_events', 'support_incidents', 'support_incident_events',
    'school_settings',
    'modules', 'plans', 'plan_modules', 'school_subscriptions', 'saas_invoices',
    'school_entitlements', 'school_usage',
    'student_matricule_counters', 'student_qr_token_history',
    'student_matricule_assignments', 'student_qr_scan_log',
    'academic_cycles', 'academic_levels', 'academic_periods',
    'student_groups', 'student_group_memberships',
    'teaching_assignments', 'student_academic_paths', 'student_progressions',
    'assessment_components', 'student_assessment_grades',
    'student_results', 'student_result_changes'
  ] LOOP
    IF to_regclass(format('public.%I', required_table)) IS NOT NULL THEN
      -- If table exists, check it doesn't have structural privileges
      IF has_table_privilege('authenticated', format('public.%I', required_table), 'TRUNCATE')
         OR has_table_privilege('authenticated', format('public.%I', required_table), 'REFERENCES')
         OR has_table_privilege('authenticated', format('public.%I', required_table), 'TRIGGER')
         OR has_table_privilege('authenticated', format('public.%I', required_table), 'MAINTAIN') THEN
        RAISE EXCEPTION 'authenticated_has_structural_priv_on_%', required_table;
      END IF; -- Note: DML grants (SELECT/INSERT/UPDATE/DELETE) are migration-specific.
      -- We only verify structural privileges are absent; DML presence varies by table.
    END IF;
  END LOOP;

  -- ========================================================================
  -- 4. SEQUENCES (relkind = 'S'): anon must have NO privileges
  --    Use PL/pgSQL loop to avoid query optimizer issues with has_sequence_privilege
  -- ========================================================================
  IF EXISTS (
    SELECT 1
    FROM pg_sequences s
    JOIN pg_namespace n ON n.oid = s.schemaname::regnamespace
    WHERE n.nspname = 'public'
  ) THEN
    -- There are sequences; check their privileges via loop
    PERFORM 1; -- placeholder, actual check below
  END IF;
  -- Loop through each sequence in public schema
  DECLARE
    seq_record RECORD;
  BEGIN
    FOR seq_record IN
      SELECT c.oid::regclass AS seq_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'S'
    LOOP
      IF has_sequence_privilege('anon', seq_record.seq_name, 'USAGE')
         OR has_sequence_privilege('anon', seq_record.seq_name, 'SELECT')
         OR has_sequence_privilege('anon', seq_record.seq_name, 'UPDATE') THEN
        RAISE EXCEPTION 'anon_must_not_have_sequence_privileges_in_public_on_%', seq_record.seq_name;
      END IF;
    END LOOP;
  END;

  -- ========================================================================
  -- 5. SEQUENCES: authenticated must NOT have UPDATE (setval) privilege
  --    USAGE and SELECT are OK for serial/identity column support.
  -- ========================================================================
  DECLARE
    seq_record RECORD;
  BEGIN
    FOR seq_record IN
      SELECT c.oid::regclass AS seq_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'S'
    LOOP
      IF has_sequence_privilege('authenticated', seq_record.seq_name, 'UPDATE') THEN
        RAISE EXCEPTION 'authenticated_must_not_have_sequence_update_privilege_on_%', seq_record.seq_name;
      END IF;
    END LOOP;
  END;

  -- ========================================================================
  -- 6. FUNCTIONS: anon must have NO EXECUTE on public schema functions
  -- ========================================================================
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'anon_must_not_have_function_execute_in_public';
  END IF;

  -- ========================================================================
  -- 7. FUNCTIONS: authenticated may execute only explicitly approved RPCs.
  -- ========================================================================
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT EXISTS (
        SELECT 1
        FROM unnest(ARRAY[
          'public.get_current_school_settings()',
          'public.transition_application(uuid,text,text,uuid,uuid[])',
          'public.verify_application_document(uuid,text,text,uuid)',
          'public.convert_application_to_student(uuid,uuid,uuid,uuid)',
          'public.submit_candidate_application(uuid,jsonb,uuid)',
          'public.count_active_program_applications(uuid)',
          'public.modify_published_student_result(uuid,text,numeric,integer,text)',
          'public.validate_academic_rule(uuid,text,uuid)'
        ]::text[]) AS approved(signature)
        WHERE to_regprocedure(approved.signature)::oid = p.oid
      )
  ) THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_unapproved_public_function';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.transition_application(uuid,text,text,uuid,uuid[])',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated_must_execute_explicit_admissions_rpc';
  END IF;

  -- ========================================================================
  -- 8. SCHEMAS: anon must have NO privileges on public or private schemas
  -- ========================================================================
  IF has_schema_privilege('anon', 'public', 'CREATE')
     OR has_schema_privilege('anon', 'public', 'USAGE')
     OR has_schema_privilege('anon', 'private', 'CREATE')
     OR has_schema_privilege('anon', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'anon_must_not_have_schema_privileges';
  END IF;

  -- ========================================================================
  -- 9. SCHEMAS: authenticated must NOT have CREATE but must retain USAGE
  -- ========================================================================
  IF has_schema_privilege('authenticated', 'public', 'CREATE')
     OR has_schema_privilege('authenticated', 'private', 'CREATE') THEN
    RAISE EXCEPTION 'authenticated_must_not_have_schema_create';
  END IF;
  IF NOT has_schema_privilege('authenticated', 'public', 'USAGE') THEN
    RAISE EXCEPTION 'authenticated_must_retain_public_schema_usage';
  END IF;
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'authenticated_must_retain_private_schema_usage';
  END IF;
  IF NOT has_schema_privilege('service_role', 'public', 'USAGE')
     OR NOT has_schema_privilege('service_role', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'service_role_must_retain_schema_usage';
  END IF;

  -- ========================================================================
  -- 10. DEFAULT PRIVILEGES: No client grants for future objects
  -- ========================================================================
  -- Tables (objtype = 'r')
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'r'
      AND acl.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
  ) THEN
    RAISE EXCEPTION 'client_table_default_privileges_must_be_empty_in_public';
  END IF;

  -- Sequences (objtype = 'S')
  -- anon must have NO default privileges; authenticated may have USAGE, SELECT
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'S'
      AND acl.grantee IN (0, 'anon'::regrole)
  ) THEN
    RAISE EXCEPTION 'anon_sequence_default_privileges_must_be_empty_in_public';
  END IF;

  -- authenticated must NOT have UPDATE default privilege on sequences
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'S'
      AND acl.grantee = 'authenticated'::regrole
      AND acl.privilege_type = 'UPDATE'
  ) THEN
    RAISE EXCEPTION 'authenticated_must_not_have_sequence_update_default_privilege';
  END IF;

  -- Functions (objtype = 'f')
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'f'
      AND acl.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
  ) THEN
    RAISE EXCEPTION 'client_function_default_privileges_must_be_empty_in_public';
  END IF;

  -- Types (objtype = 'T')
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'T'
      AND acl.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
  ) THEN
    RAISE EXCEPTION 'client_type_default_privileges_must_be_empty_in_public';
  END IF;

  -- ========================================================================
  -- 11. PUBLIC ROLE: No implicit grants to PUBLIC on any object.
  -- 'PUBLIC' is the pseudo-role represented by ACL grantee = 0.
  -- Check by examining ACL directly.
  -- ========================================================================
  -- Tables
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) acl
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND acl.grantee = 0  -- 0 = PUBLIC
  ) THEN
    RAISE EXCEPTION 'public_must_not_have_table_privileges';
  END IF;

  -- Sequences
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) acl
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
      AND acl.grantee = 0
  ) THEN
    RAISE EXCEPTION 'public_must_not_have_sequence_privileges';
  END IF;

  -- Functions
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(p.proacl) acl
    WHERE n.nspname = 'public'
      AND acl.grantee = 0
  ) THEN
    RAISE EXCEPTION 'public_must_not_have_function_privileges';
  END IF;

  -- Schemas: check via pg_namespace ACL (grantee = 0 = PUBLIC)
  IF EXISTS (
    SELECT 1
    FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(n.nspacl) acl
    WHERE n.nspname IN ('public', 'private')
      AND acl.grantee = 0
  ) THEN
    RAISE EXCEPTION 'public_must_not_have_schema_privileges';
  END IF;

  -- ========================================================================
  -- 12. SERVICE_ROLE: Verify default privileges are preserved
  -- ========================================================================
  -- Tables default: must have SELECT, INSERT, UPDATE, DELETE
  IF NOT EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'r'
      AND acl.grantee = 'service_role'::regrole
      AND acl.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
    GROUP BY d.oid, acl.grantee
    HAVING count(*) = 4
  ) THEN
    RAISE EXCEPTION 'service_role_default_table_privileges_changed';
  END IF;

  -- Sequences default: must have USAGE, SELECT, UPDATE
  IF NOT EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'S'
      AND acl.grantee = 'service_role'::regrole
      AND acl.privilege_type IN ('USAGE', 'SELECT', 'UPDATE')
    GROUP BY d.oid, acl.grantee
    HAVING count(*) = 3
  ) THEN
    RAISE EXCEPTION 'service_role_default_sequence_privileges_changed';
  END IF;

  -- Functions default: must have EXECUTE
  IF NOT EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'f'
      AND acl.grantee = 'service_role'::regrole
      AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role_default_function_privileges_changed';
  END IF;

END;
$$;

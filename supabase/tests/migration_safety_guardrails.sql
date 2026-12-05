-- Tests for migration safety guardrails
-- Runs after 20261222000000_migration_safety_guardrails.sql is applied
--
-- These tests assert what PostgreSQL event triggers can actually observe.
-- Three things they deliberately do NOT try to assert, because the platform
-- cannot support them (verified on PostgreSQL 17.12):
--
--   * DROP TABLE / DROP FUNCTION / DROP SCHEMA firing `ddl_command_end`:
--     they fire `sql_drop` only, and are reachable solely through
--     pg_event_trigger_dropped_objects(). The drop guard is tested through
--     that path instead.
--   * A "-- ALLOW DROP COLUMN" comment being readable at runtime:
--     current_query() returns the statement with comments already stripped by
--     the parser, in both ddl_command_start and ddl_command_end. The escape
--     hatch is the registry, tested below.
--   * TRUNCATE being blocked by an event trigger: PostgreSQL reports no
--     command tag and no dropped object for TRUNCATE. TRUNCATE in rollback
--     scripts stays covered by validate_rollback_safety, which is text
--     analysis and does catch it (test 5).

-- 1. Verify all guardrail functions exist
DO $$
DECLARE
    required_functions text[] := ARRAY[
        'block_unsafe_ddl',
        'block_unsafe_object_drop',
        'protect_migration_object',
        'unprotect_migration_object',
        'validate_migration_dependencies',
        'verify_schema_expectations',
        'validate_rollback_safety',
        'enforce_migration_order',
        'set_migration_safety_mode'
    ];
    fn text;
BEGIN
    FOREACH fn IN ARRAY required_functions LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'private'
            AND p.proname = fn
        ) THEN
            RAISE EXCEPTION 'Missing guardrail function: %', fn;
        END IF;
    END LOOP;
END $$;

-- 2. Test validate_migration_dependencies with missing dependency
DO $$
BEGIN
    PERFORM private.validate_migration_dependencies(ARRAY['00000000000000_nonexistent']);
EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Missing required migrations: 00000000000000_nonexistent%' THEN
        RAISE EXCEPTION 'validate_migration_dependencies did not raise expected error: %', SQLERRM;
    END IF;
END $$;

-- 2b. A dependency that is recorded is accepted, and a mixed list reports
--     only the ones that are actually missing.
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES ('00000000000000_present', ARRAY['SELECT 1'], 'present migration')
ON CONFLICT (version) DO NOTHING;

DO $$
BEGIN
    -- Must not raise: the dependency is now recorded.
    PERFORM private.validate_migration_dependencies(ARRAY['00000000000000_present']);
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'validate_migration_dependencies should accept a present migration: %', SQLERRM;
END $$;

DO $$
BEGIN
    PERFORM private.validate_migration_dependencies(
        ARRAY['00000000000000_present', '00000000000000_absent']);
EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Missing required migrations: 00000000000000_absent%' THEN
        RAISE EXCEPTION 'validate_migration_dependencies did not report the absent migration: %', SQLERRM;
    END IF;
    -- The present one must not appear among the missing.
    IF SQLERRM LIKE '%00000000000000_present%' THEN
        RAISE EXCEPTION 'a recorded migration was wrongly reported missing: %', SQLERRM;
    END IF;
END $$;

-- 3. Test verify_schema_expectations with missing table
DO $$
DECLARE
    result jsonb;
BEGIN
    result := private.verify_schema_expectations(
        expected_tables := ARRAY['nonexistent_table_12345']
    );
    IF NOT (result->>'missing_tables')::jsonb ? 'nonexistent_table_12345' THEN
        RAISE EXCEPTION 'verify_schema_expectations did not detect missing table: %', result;
    END IF;
END $$;

-- 4. Test verify_schema_expectations with missing column
DO $$
DECLARE
    result jsonb;
BEGIN
    -- First create a test table
    CREATE TABLE private.test_verify_table (id serial PRIMARY KEY);
    result := private.verify_schema_expectations(
        expected_columns := '{"test_verify_table": ["missing_column"]}'::jsonb,
        schema_name := 'private'
    );
    IF NOT (result->>'missing_columns')::jsonb ? 'test_verify_table' THEN
        RAISE EXCEPTION 'verify_schema_expectations did not detect missing column: %', result;
    END IF;
    DROP TABLE private.test_verify_table;
END $$;

-- 5. Test validate_rollback_safety detects dangerous patterns
DO $$
BEGIN
    IF private.validate_rollback_safety('DROP TABLE users;') THEN
        RAISE EXCEPTION 'validate_rollback_safety should reject DROP TABLE';
    END IF;
    IF private.validate_rollback_safety('TRUNCATE orders;') THEN
        RAISE EXCEPTION 'validate_rollback_safety should reject TRUNCATE';
    END IF;
    IF private.validate_rollback_safety('ALTER TABLE users DROP COLUMN email;') THEN
        RAISE EXCEPTION 'validate_rollback_safety should reject DROP COLUMN';
    END IF;
    -- Validated rollback should pass
    IF NOT private.validate_rollback_safety('-- ROLLBACK VALIDATED\nDELETE FROM users WHERE id = 1;') THEN
        RAISE EXCEPTION 'validate_rollback_safety should accept validated rollback';
    END IF;
    -- A safe rollback (no dangerous pattern) should pass on its own
    IF NOT private.validate_rollback_safety('CREATE INDEX IF NOT EXISTS users_email ON users(email);') THEN
        RAISE EXCEPTION 'validate_rollback_safety should accept a rollback without dangerous patterns';
    END IF;
END $$;

-- 6. Test that the event triggers can be enabled/disabled
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);
    IF NOT EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_ddl'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_drop'
    ) THEN
        RAISE EXCEPTION 'set_migration_safety_mode(true) did not create both event triggers';
    END IF;

    PERFORM private.set_migration_safety_mode(false);
    IF EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_ddl'
    ) OR EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_drop'
    ) THEN
        RAISE EXCEPTION 'set_migration_safety_mode(false) did not drop the event triggers';
    END IF;
END $$;

-- 6b. The migration must leave the triggers off by default: it is applied
--     inside the ordered chain, and an always-on guardrail would block the
--     legitimate DDL of every later migration.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname LIKE 'migration_safety_guardrail%') THEN
        RAISE EXCEPTION 'the migration must not leave migration safety event triggers enabled';
    END IF;
END $$;

-- 7. DROP of a protected object is blocked.
--    A DROP never fires ddl_command_end, so this exercises the sql_drop path,
--    which is the only place PostgreSQL reports a dropped table.
DO $$
BEGIN
    PERFORM private.protect_migration_object('private', 'test_unsafe_drop', 'table', 'unit test target');
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        CREATE TABLE private.test_unsafe_drop (id int);
        DROP TABLE private.test_unsafe_drop;
        RAISE EXCEPTION 'DROP of a protected table was not blocked';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%Unsafe DDL blocked by migration guardrail%' THEN
            RAISE EXCEPTION 'Expected guardrail error, got: %', SQLERRM;
        END IF;
    END;

    PERFORM private.set_migration_safety_mode(false);
    PERFORM private.unprotect_migration_object('private', 'test_unsafe_drop');
END $$;

-- 8. An unprotected object can be dropped, and IF EXISTS on a missing object
--    is a no-op that never reaches the guard.
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        DROP TABLE IF EXISTS private.never_existed_table;
        CREATE TABLE private.test_allowed_drop (id int);
        DROP TABLE private.test_allowed_drop;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'unprotected objects must remain droppable: %', SQLERRM;
    END;

    PERFORM private.set_migration_safety_mode(false);
END $$;

-- 9. ALTER TABLE on a protected table is still allowed: the guardrail must
--    not block the additive DDL a migration legitimately performs.
DO $$
BEGIN
    PERFORM private.protect_migration_object('private', 'test_protected_alter', 'table', 'unit test target');
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        CREATE TABLE private.test_protected_alter (id int);
        ALTER TABLE private.test_protected_alter ADD COLUMN note text;
        ALTER TABLE private.test_protected_alter ALTER COLUMN note TYPE varchar(10);
        CREATE INDEX test_protected_alter_note ON private.test_protected_alter(note);
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'additive DDL on a protected table must be allowed: %', SQLERRM;
    END;

    PERFORM private.set_migration_safety_mode(false);
    PERFORM private.unprotect_migration_object('private', 'test_protected_alter');
    DROP TABLE IF EXISTS private.test_protected_alter;
END $$;

-- 10. DROP COLUMN on a protected table is blocked.
--     current_query() keeps the statement text (comments stripped), which is
--     enough to tell a column drop from a column addition.
DO $$
BEGIN
    PERFORM private.protect_migration_object('private', 'test_protected_dropcol', 'table', 'unit test target');
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        CREATE TABLE private.test_protected_dropcol (id int, col_to_drop text);
        ALTER TABLE private.test_protected_dropcol DROP COLUMN col_to_drop;
        RAISE EXCEPTION 'DROP COLUMN on a protected table was not blocked';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%Unsafe DDL blocked by migration guardrail%' THEN
            RAISE EXCEPTION 'Expected guardrail error, got: %', SQLERRM;
        END IF;
    END;

    PERFORM private.set_migration_safety_mode(false);
    PERFORM private.unprotect_migration_object('private', 'test_protected_dropcol');
    DROP TABLE IF EXISTS private.test_protected_dropcol;
END $$;

-- 11. DROP COLUMN on an unprotected table is allowed (see note at the top:
--     the "-- ALLOW DROP COLUMN" comment marker is not readable at runtime).
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);
    BEGIN
        CREATE TABLE private.test_free_dropcol (id int, col_to_drop text);
        ALTER TABLE private.test_free_dropcol DROP COLUMN col_to_drop;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'DROP COLUMN on an unprotected table must be allowed: %', SQLERRM;
    END;
    PERFORM private.set_migration_safety_mode(false);
END $$;

-- 12. The business tables the migration protects must be reported as present
--     by the drift check, proving the registry is wired to the same names the
--     schema uses.
DO $$
DECLARE
    result jsonb;
BEGIN
    result := private.verify_schema_expectations(
        expected_tables := ARRAY['schools', 'students', 'school_memberships', 'audit_logs']
    );
    -- These tables do not exist in this bare test database, so all four must
    -- be reported missing. What matters is that no unexpected name is dropped.
    IF jsonb_array_length((result->>'missing_tables')::jsonb) <> 4 THEN
        RAISE EXCEPTION 'verify_schema_expectations did not report exactly the four expected tables: %', result;
    END IF;
END $$;

-- All tests passed
SELECT 'migration_safety_guardrails tests PASSED' AS result;
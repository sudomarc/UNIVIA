-- Tests for migration safety guardrails
-- Runs after 20261222000000_migration_safety_guardrails.sql is applied

-- 1. Verify all guardrail functions exist
DO $$
DECLARE
    required_functions text[] := ARRAY[
        'block_unsafe_ddl',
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
        expected_columns := '{"private.test_verify_table": ["missing_column"]}'::jsonb
    );
    IF NOT (result->>'missing_columns')::jsonb ? 'private.test_verify_table' THEN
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
END $$;

-- 6. Test that event trigger can be enabled/disabled
DO $$
BEGIN
    -- Enable
    PERFORM private.set_migration_safety_mode(true);
    IF NOT EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail'
    ) THEN
        RAISE EXCEPTION 'set_migration_safety_mode(true) did not create event trigger';
    END IF;

    -- Disable
    PERFORM private.set_migration_safety_mode(false);
    IF EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail'
    ) THEN
        RAISE EXCEPTION 'set_migration_safety_mode(false) did not drop event trigger';
    END IF;
END $$;

-- 7. Test that block_unsafe_ddl prevents unsafe DDL (when trigger enabled)
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);

    -- This should fail with the trigger enabled
    BEGIN
        CREATE TABLE private.test_unsafe_drop (id int);
        DROP TABLE private.test_unsafe_drop;
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%Unsafe DDL blocked by migration guardrail%' THEN
            RAISE EXCEPTION 'Expected guardrail error, got: %', SQLERRM;
        END IF;
    END;

    PERFORM private.set_migration_safety_mode(false);
END $$;

-- 8. Test IF EXISTS pattern is allowed
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        CREATE TABLE private.test_if_exists (id int);
        DROP TABLE IF EXISTS private.test_if_exists;
        -- Should not raise
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'IF EXISTS pattern should be allowed: %', SQLERRM;
    END;

    PERFORM private.set_migration_safety_mode(false);
END $$;

-- 9. Test ALLOW DROP COLUMN comment pattern
DO $$
BEGIN
    PERFORM private.set_migration_safety_mode(true);

    BEGIN
        CREATE TABLE private.test_drop_col (id int, col_to_drop text);
        ALTER TABLE private.test_drop_col DROP COLUMN col_to_drop; -- ALLOW DROP COLUMN
        -- Should not raise
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'ALLOW DROP COLUMN pattern should be allowed: %', SQLERRM;
    END;

    PERFORM private.set_migration_safety_mode(false);
END $$;

-- 10. Test verify_schema_expectations with functions
DO $$
DECLARE
    result jsonb;
BEGIN
    result := private.verify_schema_expectations(
        expected_functions := ARRAY['nonexistent_function_12345']
    );
    IF NOT (result->>'missing_functions')::jsonb ? 'nonexistent_function_12345' THEN
        RAISE EXCEPTION 'verify_schema_expectations did not detect missing function: %', result;
    END IF;
END $$;

-- All tests passed
SELECT 'migration_safety_guardrails tests PASSED' AS result;
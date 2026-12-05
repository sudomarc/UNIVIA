-- Tests for migration rollback testing infrastructure
-- Runs after 20261222000001_migration_rollback_testing.sql is applied

-- 1. Verify all rollback testing functions exist
DO $$
DECLARE
    required_functions text[] := ARRAY[
        'create_schema_snapshot',
        'compare_schema_snapshots',
        'record_migration_checkpoint',
        'validate_rollback',
        'cleanup_migration_test_checkpoints'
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
            RAISE EXCEPTION 'Missing rollback testing function: %', fn;
        END IF;
    END LOOP;
END $$;

-- 2. Test create_schema_snapshot captures tables, indexes, policies, functions
DO $$
DECLARE
    snapshot jsonb;
BEGIN
    snapshot := private.create_schema_snapshot('public');

    -- Should have tables object
    IF NOT snapshot ? 'tables' THEN
        RAISE EXCEPTION 'Snapshot missing tables';
    END IF;

    -- Should have indexes object
    IF NOT snapshot ? 'indexes' THEN
        RAISE EXCEPTION 'Snapshot missing indexes';
    END IF;

    -- Should have policies object
    IF NOT snapshot ? 'policies' THEN
        RAISE EXCEPTION 'Snapshot missing policies';
    END IF;

    -- Should have functions object
    IF NOT snapshot ? 'functions' THEN
        RAISE EXCEPTION 'Snapshot missing functions';
    END IF;

    -- Should have triggers object
    IF NOT snapshot ? 'triggers' THEN
        RAISE EXCEPTION 'Snapshot missing triggers';
    END IF;
END $$;

-- 3. Test compare_schema_snapshots detects additions
DO $$
DECLARE
    before jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    after jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}], "new_table": [{"column": "id", "type": "integer"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    diff jsonb;
BEGIN
    diff := private.compare_schema_snapshots(before, after);
    IF NOT (diff->>'added_tables')::jsonb ? 'new_table' THEN
        RAISE EXCEPTION 'Did not detect added table: %', diff;
    END IF;
END $$;

-- 4. Test compare_schema_snapshots detects removals
DO $$
DECLARE
    before jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}], "old_table": [{"column": "id", "type": "integer"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    after jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    diff jsonb;
BEGIN
    diff := private.compare_schema_snapshots(before, after);
    IF NOT (diff->>'removed_tables')::jsonb ? 'old_table' THEN
        RAISE EXCEPTION 'Did not detect removed table: %', diff;
    END IF;
END $$;

-- 5. Test compare_schema_snapshots detects modifications
DO $$
DECLARE
    before jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    after jsonb := '{"tables": {"test_table": [{"column": "id", "type": "integer"}, {"column": "name", "type": "text"}]}, "indexes": {}, "policies": {}, "functions": {}, "triggers": {}}'::jsonb;
    diff jsonb;
BEGIN
    diff := private.compare_schema_snapshots(before, after);
    IF NOT (diff->>'modified_tables')::jsonb ? 'test_table' THEN
        RAISE EXCEPTION 'Did not detect modified table: %', diff;
    END IF;
END $$;

-- 6. Test record_migration_checkpoint and validate_rollback integration
DO $$
DECLARE
    session_id uuid := gen_random_uuid();
    checkpoint_id integer;
    validation jsonb;
BEGIN
    -- Record pre-migration checkpoint
    checkpoint_id := private.record_migration_checkpoint(
        '20261222000001', 'test_migration', 'pre_migration', session_id
    );
    IF checkpoint_id IS NULL THEN
        RAISE EXCEPTION 'record_migration_checkpoint returned NULL';
    END IF;

    -- Create a test table (simulating migration)
    CREATE TABLE private.rollback_test_table (id serial PRIMARY KEY, data text);

    -- Record post-migration checkpoint
    checkpoint_id := private.record_migration_checkpoint(
        '20261222000001', 'test_migration', 'post_migration', session_id
    );

    -- Drop the table (simulating rollback)
    DROP TABLE private.rollback_test_table;

    -- Record rollback checkpoint
    checkpoint_id := private.record_migration_checkpoint(
        '20261222000001', 'test_migration', 'rollback', session_id
    );

    -- Validate rollback
    validation := private.validate_rollback(session_id, '20261222000001');

    IF NOT (validation->>'is_clean_rollback')::boolean THEN
        RAISE EXCEPTION 'Rollback validation failed: %', validation;
    END IF;

    -- Clean up
    PERFORM private.cleanup_migration_test_checkpoints(session_id);
END $$;

-- 7. Test validate_rollback detects dirty rollback
DO $$
DECLARE
    session_id uuid := gen_random_uuid();
    validation jsonb;
BEGIN
    -- Record pre-migration checkpoint
    PERFORM private.record_migration_checkpoint(
        '20261222000002', 'test_migration_dirty', 'pre_migration', session_id
    );

    -- Create test table
    CREATE TABLE private.rollback_dirty_test (id serial PRIMARY KEY);

    -- Record post-migration checkpoint
    PERFORM private.record_migration_checkpoint(
        '20261222000002', 'test_migration_dirty', 'post_migration', session_id
    );

    -- Rollback but leave an extra object (dirty rollback)
    DROP TABLE private.rollback_dirty_test;
    CREATE TABLE private.extra_table_left_behind (id int);

    -- Record rollback checkpoint
    PERFORM private.record_migration_checkpoint(
        '20261222000002', 'test_migration_dirty', 'rollback', session_id
    );

    -- Validate rollback - should fail
    validation := private.validate_rollback(session_id, '20261222000002');

    IF (validation->>'is_clean_rollback')::boolean THEN
        RAISE EXCEPTION 'validate_rollback should detect dirty rollback';
    END IF;

    -- Clean up
    DROP TABLE private.extra_table_left_behind;
    PERFORM private.cleanup_migration_test_checkpoints(session_id);
END $$;

-- 8. Test cleanup function
DO $$
DECLARE
    session_id uuid := gen_random_uuid();
BEGIN
    PERFORM private.record_migration_checkpoint('00000000000000', 'cleanup_test', 'pre_migration', session_id);
    PERFORM private.cleanup_migration_test_checkpoints(session_id);

    IF EXISTS (
        SELECT 1 FROM private.migration_test_checkpoints WHERE test_session_id = session_id
    ) THEN
        RAISE EXCEPTION 'cleanup_migration_test_checkpoints did not remove checkpoints';
    END IF;
END $$;

-- All tests passed
SELECT 'migration_rollback_testing tests PASSED' AS result;
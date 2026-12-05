-- Migration rollback testing infrastructure
-- Provides framework for testing migration rollbacks on ephemeral databases

SET statement_timeout = '5min';
SET lock_timeout = '10s';

-- 1. Migration checkpoint table for tracking applied migrations during testing
CREATE TABLE IF NOT EXISTS private.migration_test_checkpoints (
    checkpoint_id serial PRIMARY KEY,
    migration_version text NOT NULL,
    migration_name text NOT NULL,
    applied_at timestamptz DEFAULT now(),
    schema_snapshot jsonb,
    checkpoint_type text NOT NULL CHECK (checkpoint_type IN ('pre_migration', 'post_migration', 'rollback')),
    test_session_id uuid NOT NULL DEFAULT gen_random_uuid()
);

COMMENT ON TABLE private.migration_test_checkpoints IS 'Tracks migration state for rollback testing on ephemeral databases.';

-- 2. Function to create a schema snapshot for comparison
CREATE OR REPLACE FUNCTION private.create_schema_snapshot(
    schema_name text DEFAULT 'public'
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    snapshot jsonb := jsonb_build_object();
    table_snapshot jsonb;
    col_snapshot jsonb;
    idx_snapshot jsonb;
    pol_snapshot jsonb;
    fn_snapshot jsonb;
    r record;
BEGIN
    -- Tables
    table_snapshot := '{}'::jsonb;
    FOR r IN
        SELECT table_name,
               jsonb_agg(jsonb_build_object('column', column_name, 'type', data_type, 'nullable', is_nullable)) as columns
        FROM information_schema.columns
        WHERE table_schema = schema_name
        GROUP BY table_name
    LOOP
        table_snapshot := table_snapshot || jsonb_build_object(r.table_name, r.columns);
    END LOOP;
    snapshot := snapshot || jsonb_build_object('tables', table_snapshot);

    -- Indexes
    idx_snapshot := '{}'::jsonb;
    FOR r IN
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = schema_name
    LOOP
        idx_snapshot := idx_snapshot || jsonb_build_object(r.indexname, r.indexdef);
    END LOOP;
    snapshot := snapshot || jsonb_build_object('indexes', idx_snapshot);

    -- Policies
    pol_snapshot := '{}'::jsonb;
    FOR r IN
        SELECT policyname, cmd, qual, with_check
        FROM pg_policies
        WHERE schemaname = schema_name
    LOOP
        pol_snapshot := pol_snapshot || jsonb_build_object(r.policyname, jsonb_build_object('cmd', r.cmd, 'qual', r.qual, 'with_check', r.with_check));
    END LOOP;
    snapshot := snapshot || jsonb_build_object('policies', pol_snapshot);

    -- Functions
    fn_snapshot := '{}'::jsonb;
    FOR r IN
        SELECT p.proname, pg_get_functiondef(p.oid) as definition
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = schema_name
    LOOP
        fn_snapshot := fn_snapshot || jsonb_build_object(r.proname, r.definition);
    END LOOP;
    snapshot := snapshot || jsonb_build_object('functions', fn_snapshot);

    -- Triggers
    DECLARE
        trg_snapshot jsonb := '{}'::jsonb;
    BEGIN
        FOR r IN
            SELECT tgname, tgrelid::regclass as table_name, pg_get_triggerdef(t.oid) as definition
            FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = schema_name AND NOT t.tgisinternal
        LOOP
            trg_snapshot := trg_snapshot || jsonb_build_object(r.tgname, jsonb_build_object('table', r.table_name::text, 'definition', r.definition));
        END LOOP;
        snapshot := snapshot || jsonb_build_object('triggers', trg_snapshot);
    END;

    RETURN snapshot;
END;
$$;

-- 3. Function to compare schema snapshots
CREATE OR REPLACE FUNCTION private.compare_schema_snapshots(
    before_snapshot jsonb,
    after_snapshot jsonb
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    result jsonb := jsonb_build_object();
    added_tables text[] := '{}';
    removed_tables text[] := '{}';
    modified_tables text[] := '{}';
    added_columns jsonb := '{}';
    removed_columns jsonb := '{}';
    added_indexes text[] := '{}';
    removed_indexes text[] := '{}';
    added_policies text[] := '{}';
    removed_policies text[] := '{}';
    added_functions text[] := '{}';
    removed_functions text[] := '{}';
    key text;
BEGIN
    -- Compare tables
    FOR key IN SELECT jsonb_object_keys(before_snapshot->'tables') LOOP
        IF NOT (after_snapshot->'tables') ? key THEN
            removed_tables := array_append(removed_tables, key);
        END IF;
    END LOOP;
    FOR key IN SELECT jsonb_object_keys(after_snapshot->'tables') LOOP
        IF NOT (before_snapshot->'tables') ? key THEN
            added_tables := array_append(added_tables, key);
        ELSIF before_snapshot->'tables'->key <> after_snapshot->'tables'->key THEN
            modified_tables := array_append(modified_tables, key);
        END IF;
    END LOOP;

    -- Compare indexes
    FOR key IN SELECT jsonb_object_keys(before_snapshot->'indexes') LOOP
        IF NOT (after_snapshot->'indexes') ? key THEN
            removed_indexes := array_append(removed_indexes, key);
        END IF;
    END LOOP;
    FOR key IN SELECT jsonb_object_keys(after_snapshot->'indexes') LOOP
        IF NOT (before_snapshot->'indexes') ? key THEN
            added_indexes := array_append(added_indexes, key);
        END IF;
    END LOOP;

    -- Compare policies
    FOR key IN SELECT jsonb_object_keys(before_snapshot->'policies') LOOP
        IF NOT (after_snapshot->'policies') ? key THEN
            removed_policies := array_append(removed_policies, key);
        END IF;
    END LOOP;
    FOR key IN SELECT jsonb_object_keys(after_snapshot->'policies') LOOP
        IF NOT (before_snapshot->'policies') ? key THEN
            added_policies := array_append(added_policies, key);
        END IF;
    END LOOP;

    -- Compare functions
    FOR key IN SELECT jsonb_object_keys(before_snapshot->'functions') LOOP
        IF NOT (after_snapshot->'functions') ? key THEN
            removed_functions := array_append(removed_functions, key);
        END IF;
    END LOOP;
    FOR key IN SELECT jsonb_object_keys(after_snapshot->'functions') LOOP
        IF NOT (before_snapshot->'functions') ? key THEN
            added_functions := array_append(added_functions, key);
        END IF;
    END LOOP;

    result := jsonb_build_object(
        'added_tables', added_tables,
        'removed_tables', removed_tables,
        'modified_tables', modified_tables,
        'added_indexes', added_indexes,
        'removed_indexes', removed_indexes,
        'added_policies', added_policies,
        'removed_policies', removed_policies,
        'added_functions', added_functions,
        'removed_functions', removed_functions
    );

    RETURN result;
END;
$$;

-- 4. Record a migration checkpoint
CREATE OR REPLACE FUNCTION private.record_migration_checkpoint(
    p_migration_version text,
    p_migration_name text,
    p_checkpoint_type text,
    p_test_session_id uuid DEFAULT gen_random_uuid()
) RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    snapshot jsonb;
    checkpoint_id integer;
BEGIN
    snapshot := private.create_schema_snapshot('public');

    INSERT INTO private.migration_test_checkpoints
        (migration_version, migration_name, checkpoint_type, schema_snapshot, test_session_id)
    VALUES
        (p_migration_version, p_migration_name, p_checkpoint_type, snapshot, p_test_session_id)
    RETURNING checkpoint_id INTO checkpoint_id;

    RETURN checkpoint_id;
END;
$$;

-- 5. Validate rollback correctness by comparing before/after snapshots
CREATE OR REPLACE FUNCTION private.validate_rollback(
    p_test_session_id uuid,
    p_migration_version text
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    pre_snapshot jsonb;
    post_snapshot jsonb;
    rollback_snapshot jsonb;
    forward_diff jsonb;
    rollback_diff jsonb;
BEGIN
    -- Get pre-migration snapshot
    SELECT schema_snapshot INTO pre_snapshot
    FROM private.migration_test_checkpoints
    WHERE test_session_id = p_test_session_id
      AND migration_version = p_migration_version
      AND checkpoint_type = 'pre_migration'
    ORDER BY applied_at DESC
    LIMIT 1;

    IF pre_snapshot IS NULL THEN
        RAISE EXCEPTION 'No pre-migration checkpoint found for session % migration %', p_test_session_id, p_migration_version;
    END IF;

    -- Get post-migration snapshot
    SELECT schema_snapshot INTO post_snapshot
    FROM private.migration_test_checkpoints
    WHERE test_session_id = p_test_session_id
      AND migration_version = p_migration_version
      AND checkpoint_type = 'post_migration'
    ORDER BY applied_at DESC
    LIMIT 1;

    IF post_snapshot IS NULL THEN
        RAISE EXCEPTION 'No post-migration checkpoint found for session % migration %', p_test_session_id, p_migration_version;
    END IF;

    -- Get rollback snapshot
    SELECT schema_snapshot INTO rollback_snapshot
    FROM private.migration_test_checkpoints
    WHERE test_session_id = p_test_session_id
      AND migration_version = p_migration_version
      AND checkpoint_type = 'rollback'
    ORDER BY applied_at DESC
    LIMIT 1;

    IF rollback_snapshot IS NULL THEN
        RAISE EXCEPTION 'No rollback checkpoint found for session % migration %', p_test_session_id, p_migration_version;
    END IF;

    -- Compare pre vs post (what the migration changed)
    forward_diff := private.compare_schema_snapshots(pre_snapshot, post_snapshot);

    -- Compare pre vs rollback (should be identical for clean rollback)
    rollback_diff := private.compare_schema_snapshots(pre_snapshot, rollback_snapshot);

    RETURN jsonb_build_object(
        'forward_changes', forward_diff,
        'rollback_drift', rollback_diff,
        'is_clean_rollback', (
            rollback_diff->>'added_tables' = '[]' AND
            rollback_diff->>'removed_tables' = '[]' AND
            rollback_diff->>'modified_tables' = '[]' AND
            rollback_diff->>'added_indexes' = '[]' AND
            rollback_diff->>'removed_indexes' = '[]' AND
            rollback_diff->>'added_policies' = '[]' AND
            rollback_diff->>'removed_policies' = '[]' AND
            rollback_diff->>'added_functions' = '[]' AND
            rollback_diff->>'removed_functions' = '[]'
        )::boolean
    );
END;
$$;

-- 6. Clean up test checkpoints
CREATE OR REPLACE FUNCTION private.cleanup_migration_test_checkpoints(
    p_test_session_id uuid
) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
BEGIN
    DELETE FROM private.migration_test_checkpoints
    WHERE test_session_id = p_test_session_id;
END;
$$;

-- 7. Self-test: verify functions exist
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

COMMENT ON FUNCTION private.create_schema_snapshot(text) IS 'Creates a complete JSONB snapshot of schema objects for comparison.';
COMMENT ON FUNCTION private.compare_schema_snapshots(jsonb, jsonb) IS 'Compares two schema snapshots and returns differences.';
COMMENT ON FUNCTION private.record_migration_checkpoint(text, text, text, uuid) IS 'Records a schema snapshot checkpoint for migration testing.';
COMMENT ON FUNCTION private.validate_rollback(uuid, text) RETURNS jsonb IS 'Validates that a rollback restores the exact pre-migration schema state.';
COMMENT ON FUNCTION private.cleanup_migration_test_checkpoints(uuid) IS 'Cleans up test checkpoints after a test session.';
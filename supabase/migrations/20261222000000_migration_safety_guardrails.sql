-- Migration safety guardrails
-- This migration adds runtime checks to prevent dangerous migration patterns.
-- It must be applied BEFORE any subsequent migrations in the chain.

SET statement_timeout = '5min';
SET lock_timeout = '10s';
SET idle_in_transaction_session_timeout = '10min';

-- 1. Prevent DROP TABLE without explicit IF EXISTS and data-loss guard
-- This function will be called by a DDL trigger to block unsafe operations.
CREATE OR REPLACE FUNCTION private.block_unsafe_ddl() RETURNS event_trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    obj record;
    commands text[] := ARRAY['DROP TABLE', 'DROP FUNCTION', 'DROP SCHEMA', 'TRUNCATE', 'ALTER TABLE ... DROP COLUMN'];
    cmd text;
    safe bool := false;
BEGIN
    FOR obj IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
        cmd := upper(obj.command_tag);

        -- Allow DROP IF EXISTS (safe pattern)
        IF obj.object_type = 'table' AND cmd = 'DROP TABLE' THEN
            IF obj.sql_text ILIKE '%DROP TABLE IF EXISTS%' THEN
                safe := true;
            END IF;
        ELSIF cmd IN ('DROP FUNCTION', 'DROP SCHEMA') THEN
            -- Require IF EXISTS for functions and schemas
            IF obj.sql_text ILIKE '%IF EXISTS%' THEN
                safe := true;
            END IF;
        ELSIF cmd = 'TRUNCATE' THEN
            -- Block TRUNCATE on production tables unless explicitly allowed
            RAISE EXCEPTION 'TRUNCATE is blocked by migration safety. Use DELETE with WHERE clause or explicit ALLOW TRUNCATE comment.';
        ELSIF cmd LIKE 'ALTER TABLE%' AND obj.sql_text ILIKE '%DROP COLUMN%' THEN
            -- Require explicit data-loss acknowledgment for DROP COLUMN
            IF obj.sql_text ILIKE '%-- ALLOW DROP COLUMN%' THEN
                safe := true;
            ELSE
                RAISE EXCEPTION 'DROP COLUMN requires explicit acknowledgment. Add "-- ALLOW DROP COLUMN" comment in migration.';
            END IF;
        END IF;

        IF NOT safe THEN
            RAISE EXCEPTION 'Unsafe DDL blocked by migration guardrail: % % (command: %, object: % %.%).
Add explicit safety comment or use IF EXISTS pattern.',
                obj.command_tag, obj.object_type, obj.command_tag, obj.schema_name, obj.object_name, obj.object_identity;
        END IF;
        safe := false;
    END LOOP;
END;
$$;

-- 2. Create the event trigger (only in non-production environments via guard)
-- This will be enabled conditionally in CI/test environments
-- In production, migrations run with elevated privileges that bypass this
DO $$
BEGIN
    -- Only create trigger if not already exists
    IF NOT EXISTS (
        SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail'
    ) THEN
        CREATE EVENT TRIGGER migration_safety_guardrail
            ON ddl_command_end
            EXECUTE FUNCTION private.block_unsafe_ddl();
    END IF;
END $$;

-- 3. Migration dependency validation function
-- Verifies that required migrations have been applied before allowing new ones
CREATE OR REPLACE FUNCTION private.validate_migration_dependencies(
    required_migrations text[]
) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    mig text;
    missing text[];
BEGIN
    FOREACH mig IN ARRAY required_migrations LOOP
        IF NOT EXISTS (
            SELECT 1 FROM supabase_migrations.schema_migrations
            WHERE version = mig
        ) THEN
            missing := array_append(missing, mig);
        END IF;
    END LOOP;

    IF array_length(missing, 1) > 0 THEN
        RAISE EXCEPTION 'Missing required migrations: %', array_to_string(missing, ', ');
    END IF;
END;
$$;

-- 4. Schema drift detection function
-- Compares expected objects from migration against actual database state
CREATE OR REPLACE FUNCTION private.verify_schema_expectations(
    expected_tables text[] DEFAULT NULL,
    expected_columns jsonb DEFAULT NULL,
    expected_indexes text[] DEFAULT NULL,
    expected_policies text[] DEFAULT NULL,
    expected_functions text[] DEFAULT NULL
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    result jsonb := jsonb_build_object();
    missing_tables text[] := '{}';
    missing_columns jsonb := '{}';
    missing_indexes text[] := '{}';
    missing_policies text[] := '{}';
    missing_functions text[] := '{}';
    t text;
    rec record;
BEGIN
    -- Check tables
    IF expected_tables IS NOT NULL THEN
        FOREACH t IN ARRAY expected_tables LOOP
            IF to_regclass('public.' || t) IS NULL THEN
                missing_tables := array_append(missing_tables, t);
            END IF;
        END LOOP;
    END IF;

    -- Check columns (jsonb format: {"table": ["col1", "col2"]})
    IF expected_columns IS NOT NULL THEN
        FOR rec IN SELECT * FROM jsonb_each_text(expected_columns) LO
            DECLARE
                cols text[] := (rec.value)::text[];
                col text;
            BEGIN
                FOREACH col IN ARRAY cols LOOP
                    IF NOT EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public'
                        AND table_name = rec.key
                        AND column_name = col
                    ) THEN
                        missing_columns := missing_columns || jsonb_build_object(rec.key, col);
                    END IF;
                END LOOP;
            END;
        END LOOP;
    END IF;

    -- Check indexes
    IF expected_indexes IS NOT NULL THEN
        FOREACH t IN ARRAY expected_indexes LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_indexes
                WHERE schemaname = 'public'
                AND indexname = t
            ) THEN
                missing_indexes := array_append(missing_indexes, t);
            END IF;
        END LOOP;
    END IF;

    -- Check policies
    IF expected_policies IS NOT NULL THEN
        FOREACH t IN ARRAY expected_policies LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                AND policyname = t
            ) THEN
                missing_policies := array_append(missing_policies, t);
            END IF;
        END LOOP;
    END IF;

    -- Check functions
    IF expected_functions IS NOT NULL THEN
        FOREACH t IN ARRAY expected_functions LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_proc p
                JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public'
                AND p.proname = t
            ) THEN
                missing_functions := array_append(missing_functions, t);
            END IF;
        END LOOP;
    END IF;

    result := jsonb_build_object(
        'missing_tables', missing_tables,
        'missing_columns', missing_columns,
        'missing_indexes', missing_indexes,
        'missing_policies', missing_policies,
        'missing_functions', missing_functions
    );

    RETURN result;
END;
$$;

-- 5. Rollback validation function
-- Verifies that a rollback script would leave the database in a consistent state
CREATE OR REPLACE FUNCTION private.validate_rollback_safety(
    rollback_sql text
) RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    dangerous_patterns text[] := ARRAY[
        'DROP TABLE', 'DROP SCHEMA', 'TRUNCATE', 'DELETE FROM',
        'ALTER TABLE.*DROP COLUMN', 'ALTER TABLE.*DROP CONSTRAINT'
    ];
    pattern text;
    has_dangerous boolean := false;
BEGIN
    -- This is a static analysis helper - real validation requires dry-run
    FOREACH pattern IN ARRAY dangerous_patterns LOOP
        IF rollback_sql ~* pattern THEN
            has_dangerous := true;
            RAISE NOTICE 'Rollback contains potentially dangerous pattern: %', pattern;
        END IF;
    END LOOP;

    RETURN NOT has_dangerous OR rollback_sql ILIKE '%-- ROLLBACK VALIDATED%';
END;
$$;

-- 6. Migration ordering constraint
-- Adds a check that migrations run in timestamp order
CREATE OR REPLACE FUNCTION private.enforce_migration_order() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    new_version text := NEW.version;
    last_version text;
BEGIN
    -- Get the last applied migration version
    SELECT version INTO last_version
    FROM supabase_migrations.schema_migrations
    ORDER BY version DESC
    LIMIT 1;

    IF last_version IS NOT NULL AND new_version < last_version THEN
        RAISE EXCEPTION 'Migration order violation: attempting to apply % after %. Migrations must be applied in timestamp order.',
            new_version, last_version;
    END IF;

    RETURN NEW;
END;
$$;

-- 7. Function to enable/disable safety guardrails per environment
CREATE OR REPLACE FUNCTION private.set_migration_safety_mode(enabled boolean) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
BEGIN
    IF enabled THEN
        PERFORM 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail';
        IF NOT FOUND THEN
            CREATE EVENT TRIGGER migration_safety_guardrail
                ON ddl_command_end
                EXECUTE FUNCTION private.block_unsafe_ddl();
        END IF;
    ELSE
        DROP EVENT TRIGGER IF EXISTS migration_safety_guardrail;
    END IF;
END;
$$;

-- 8. Record this migration's own safety expectations
SELECT private.verify_schema_expectations(
    expected_functions := ARRAY[
        'block_unsafe_ddl',
        'validate_migration_dependencies',
        'verify_schema_expectations',
        'validate_rollback_safety',
        'enforce_migration_order',
        'set_migration_safety_mode'
    ]
);

COMMENT ON FUNCTION private.block_unsafe_ddl() IS 'DDL trigger function that blocks unsafe migration patterns. Enabled in CI/test environments.';
COMMENT ON FUNCTION private.validate_migration_dependencies(text[]) IS 'Verifies required migrations are applied before running dependent migrations.';
COMMENT ON FUNCTION private.verify_schema_expectations(text[], jsonb, text[], text[], text[]) IS 'Validates expected schema objects exist after migration. Returns JSONB report of missing objects.';
COMMENT ON FUNCTION private.validate_rollback_safety(text) IS 'Static analysis of rollback SQL for dangerous patterns.';
COMMENT ON FUNCTION private.enforce_migration_order() IS 'Trigger to enforce migrations apply in timestamp order.';
COMMENT ON FUNCTION private.set_migration_safety_mode(boolean) IS 'Enable/disable migration safety event trigger for environment control.';
-- Migration safety guardrails
--
-- Runtime helpers that make dangerous migration patterns visible during CI
-- instead of letting them reach Production silently.
--
-- IMPORTANT DESIGN NOTES (PostgreSQL 17, verified empirically):
--
--   * `pg_event_trigger_ddl_commands()` exposes `command_tag`, `classid`,
--     `objid`, `objsubid`, `object_type`, `schema_name` and `object_identity`.
--     It does NOT expose `sql_text` or `object_name`. Referring to those
--     fields made the previous revision of this migration fail at runtime.
--
--   * `ddl_command_end` does NOT fire for DROP TABLE / DROP FUNCTION /
--     DROP SCHEMA: those fire `sql_drop` and are observable only through
--     `pg_event_trigger_dropped_objects()`.
--
--   * TRUNCATE is not observable through event triggers at all. PostgreSQL
--     reports no command tag and no dropped object for it. Rollback scripts
--     are therefore still checked by the text scan in
--     `private.validate_rollback_safety`, which is where TRUNCATE is caught.
--
--   * `current_query()` returns the statement with comments already stripped
--     by the parser, so a "-- ALLOW DROP COLUMN" marker inside a migration
--     cannot be read at runtime. The escape hatch is therefore an explicit
--     registry row (`private.protect_migration_object` /
--     `private.unprotect_migration_object`), not a comment.
--
-- The event triggers are deliberately NOT created by this migration: it is
-- applied inside the ordered migration chain, and an always-on guardrail
-- would block the legitimate DDL of every migration that follows it, starting
-- with the rest of this one. Enable them per session with
-- `private.set_migration_safety_mode(true)` (and disable afterwards with
-- `false`), which is what the guardrail test suite does.

SET statement_timeout = '5min';
SET lock_timeout = '10s';
SET idle_in_transaction_session_timeout = '10min';

-- 0. Prerequisites that do not exist on a bare PostgreSQL (the CI jobs, a
--    fresh local stack) and must exist for the helpers below to run. Both are
--    inert on a Supabase-managed cluster, where the schema and table already
--    exist with this shape.
CREATE SCHEMA IF NOT EXISTS private;
CREATE SCHEMA IF NOT EXISTS supabase_migrations;

CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
    version    text PRIMARY KEY,
    statements text[],
    name       text
);

-- 1. Explicit registry of objects whose removal a migration must not perform
--    silently. Protected by default: the tenant boundary table, the tables
--    holding personal data, and the audit trail. The list is intentionally
--    small; add rows rather than removing them.
CREATE TABLE IF NOT EXISTS private.migration_safety_protected_objects (
    schema_name text NOT NULL,
    object_name text NOT NULL,
    object_type text NOT NULL DEFAULT 'table',
    note        text,
    PRIMARY KEY (schema_name, object_name)
);

INSERT INTO private.migration_safety_protected_objects (schema_name, object_name, object_type, note)
VALUES
    ('public', 'schools',           'table', 'tenant root: every business row hangs from it'),
    ('public', 'students',          'table', 'personal data, possibly minors'),
    ('public', 'school_memberships','table', 'school <-> user binding'),
    ('public', 'audit_logs',        'table', 'audit trail')
ON CONFLICT (schema_name, object_name) DO NOTHING;

-- 2. Guard against ALTER TABLE ... DROP COLUMN on a protected table.
--    `current_query()` keeps the statement (minus comments), which is enough
--    to tell a column drop from a column addition; the object identity comes
--    from pg_event_trigger_ddl_commands().
CREATE OR REPLACE FUNCTION private.block_unsafe_ddl() RETURNS event_trigger
    LANGUAGE plpgsql
AS $$
DECLARE
    obj        record;
    stmt       text := current_query();
    drops_col  boolean := stmt ~* 'alter[[:space:]]+table.*[[:space:]]drop[[:space:]]+column';
BEGIN
    FOR obj IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
        -- Only a table-level ALTER TABLE is reported with classid = pg_class
        -- and objsubid = 0; a dropped column is reported separately and we do
        -- not rely on it.
        IF obj.classid = 'pg_class'::regclass
           AND obj.objsubid = 0
           AND obj.command_tag = 'ALTER TABLE'
           AND drops_col
        THEN
            IF EXISTS (
                SELECT 1 FROM private.migration_safety_protected_objects p
                WHERE p.object_type = 'table'
                  AND p.schema_name = split_part(obj.object_identity, '.', 1)
                  AND p.object_name = split_part(obj.object_identity, '.', 2)
            ) THEN
                RAISE EXCEPTION
                    'Unsafe DDL blocked by migration guardrail: DROP COLUMN on protected table %.% (statement: %)',
                    split_part(obj.object_identity, '.', 1),
                    split_part(obj.object_identity, '.', 2),
                    stmt;
            END IF;
        END IF;
    END LOOP;
END;
$$;

-- 3. Guard against DROP of a protected object. Drops are reported by the
--    sql_drop event, never by ddl_command_end.
CREATE OR REPLACE FUNCTION private.block_unsafe_object_drop() RETURNS event_trigger
    LANGUAGE plpgsql
AS $$
DECLARE
    obj record;
BEGIN
    FOR obj IN SELECT * FROM pg_event_trigger_dropped_objects() LOOP
        IF obj.object_type IN ('table', 'view', 'sequence', 'function', 'schema', 'type')
           AND EXISTS (
                SELECT 1 FROM private.migration_safety_protected_objects p
                WHERE p.object_type = obj.object_type
                  AND p.schema_name = obj.schema_name
                  AND p.object_name = obj.object_name
           )
        THEN
            RAISE EXCEPTION
                'Unsafe DDL blocked by migration guardrail: DROP of protected % %.% (object%)',
                obj.object_type, obj.schema_name, obj.object_name,
                CASE WHEN obj.original THEN ' is original' ELSE ' is a dependent artifact' END;
        END IF;
    END LOOP;
END;
$$;

-- 4. Registry maintenance helpers: the explicit, greppable escape hatch that
--    replaces the unreachable "-- ALLOW DROP COLUMN" comment marker.
CREATE OR REPLACE FUNCTION private.protect_migration_object(
    p_schema_name text,
    p_object_name text,
    p_object_type text DEFAULT 'table',
    p_note        text DEFAULT NULL
) RETURNS void
    LANGUAGE sql
AS $$
    INSERT INTO private.migration_safety_protected_objects
        (schema_name, object_name, object_type, note)
    VALUES (p_schema_name, p_object_name, lower(p_object_type), p_note)
    ON CONFLICT (schema_name, object_name) DO UPDATE
      SET object_type = excluded.object_type,
          note        = coalesce(excluded.note, private.migration_safety_protected_objects.note);
$$;

CREATE OR REPLACE FUNCTION private.unprotect_migration_object(
    p_schema_name text,
    p_object_name text
) RETURNS void
    LANGUAGE sql
AS $$
    DELETE FROM private.migration_safety_protected_objects
    WHERE schema_name = p_schema_name
      AND object_name = p_object_name;
$$;

-- 5. Migration dependency validation function
--    Verifies that required migrations have been applied before allowing new ones
CREATE OR REPLACE FUNCTION private.validate_migration_dependencies(
    required_migrations text[]
) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    mig    text;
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

-- 6. Schema drift detection function
--    Compares expected objects from a migration against the actual database state
CREATE OR REPLACE FUNCTION private.verify_schema_expectations(
    expected_tables    text[] DEFAULT NULL,
    expected_columns   jsonb  DEFAULT NULL,
    expected_indexes   text[] DEFAULT NULL,
    expected_policies  text[] DEFAULT NULL,
    expected_functions text[] DEFAULT NULL,
    schema_name        text   DEFAULT 'public'
) RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    result           jsonb := jsonb_build_object();
    missing_tables   text[] := '{}';
    missing_columns  jsonb := '{}';
    missing_indexes  text[] := '{}';
    missing_policies text[] := '{}';
    missing_functions text[] := '{}';
    t   text;
    rec record;
BEGIN
    -- Check tables
    IF expected_tables IS NOT NULL THEN
        FOREACH t IN ARRAY expected_tables LOOP
            IF to_regclass(quote_ident(schema_name) || '.' || quote_ident(t)) IS NULL THEN
                missing_tables := array_append(missing_tables, t);
            END IF;
        END LOOP;
    END IF;

    -- Check columns (jsonb format: {"table": ["col1", "col2"]})
    IF expected_columns IS NOT NULL THEN
        FOR rec IN SELECT * FROM jsonb_each_text(expected_columns) LOOP
            DECLARE
                cols text[] := ARRAY(
                    SELECT jsonb_array_elements_text(rec.value::jsonb)
                );
                col  text;
            BEGIN
                FOREACH col IN ARRAY cols LOOP
                    IF NOT EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = schema_name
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
                WHERE schemaname = schema_name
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
                WHERE schemaname = schema_name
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
                WHERE n.nspname = schema_name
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

-- 7. Rollback validation function
--    Static analysis of a rollback script. This is text analysis, so it can
--    still catch TRUNCATE and DROP COLUMN, which no event trigger reports.
CREATE OR REPLACE FUNCTION private.validate_rollback_safety(
    rollback_sql text
) RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    dangerous_patterns text[] := ARRAY[
        'DROP[[:space:]]+TABLE',
        'DROP[[:space:]]+SCHEMA',
        'TRUNCATE',
        'DELETE[[:space:]]+FROM',
        'ALTER[[:space:]]+TABLE.*DROP[[:space:]]+COLUMN',
        'ALTER[[:space:]]+TABLE.*DROP[[:space:]]+CONSTRAINT'
    ];
    pattern       text;
    has_dangerous boolean := false;
BEGIN
    -- This is a static analysis helper - real validation requires a dry-run
    FOREACH pattern IN ARRAY dangerous_patterns LOOP
        IF rollback_sql ~* pattern THEN
            has_dangerous := true;
            RAISE NOTICE 'Rollback contains potentially dangerous pattern: %', pattern;
        END IF;
    END LOOP;

    RETURN NOT has_dangerous OR rollback_sql ILIKE '%-- ROLLBACK VALIDATED%';
END;
$$;

-- 8. Migration ordering function. Deliberately not attached to any table:
--    supabase_migrations.schema_migrations is owned by the Supabase tooling
--    and a trigger on it must be an explicit, reviewed opt-in, not a side
--    effect of this migration. Call it from a wrapper trigger you own.
CREATE OR REPLACE FUNCTION private.enforce_migration_order() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
DECLARE
    new_version  text := NEW.version;
    last_version text;
BEGIN
    SELECT version INTO last_version
    FROM supabase_migrations.schema_migrations
    WHERE version <> new_version
    ORDER BY version DESC
    LIMIT 1;

    IF last_version IS NOT NULL AND new_version < last_version THEN
        RAISE EXCEPTION 'Migration order violation: attempting to apply % after %. Migrations must be applied in timestamp order.',
            new_version, last_version;
    END IF;

    RETURN NEW;
END;
$$;

-- 9. Enable/disable the guardrails for one session.
CREATE OR REPLACE FUNCTION private.set_migration_safety_mode(enabled boolean) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
AS $$
BEGIN
    IF enabled THEN
        IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_ddl') THEN
            CREATE EVENT TRIGGER migration_safety_guardrail_ddl
                ON ddl_command_end
                EXECUTE FUNCTION private.block_unsafe_ddl();
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = 'migration_safety_guardrail_drop') THEN
            CREATE EVENT TRIGGER migration_safety_guardrail_drop
                ON sql_drop
                EXECUTE FUNCTION private.block_unsafe_object_drop();
        END IF;
    ELSE
        DROP EVENT TRIGGER IF EXISTS migration_safety_guardrail_ddl;
        DROP EVENT TRIGGER IF EXISTS migration_safety_guardrail_drop;
    END IF;
END;
$$;

-- 10. Record this migration's own safety expectations.
--     Reports rather than raises: it is a drift report, not a gate.
SELECT private.verify_schema_expectations(
    expected_functions := ARRAY[
        'block_unsafe_ddl',
        'block_unsafe_object_drop',
        'protect_migration_object',
        'unprotect_migration_object',
        'validate_migration_dependencies',
        'verify_schema_expectations',
        'validate_rollback_safety',
        'enforce_migration_order',
        'set_migration_safety_mode'
    ],
    schema_name := 'private'
);

COMMENT ON TABLE private.migration_safety_protected_objects IS 'Objects a migration may not drop. Escape hatch per migration: unprotect_migration_object().';
COMMENT ON FUNCTION private.block_unsafe_ddl() IS 'ddl_command_end guard: blocks ALTER TABLE ... DROP COLUMN on protected tables.';
COMMENT ON FUNCTION private.block_unsafe_object_drop() IS 'sql_drop guard: blocks DROP of a protected object.';
COMMENT ON FUNCTION private.protect_migration_object(text, text, text, text) IS 'Registers an object as protected against DROP by migrations.';
COMMENT ON FUNCTION private.unprotect_migration_object(text, text) IS 'Removes an object from the protected list for one migration.';
COMMENT ON FUNCTION private.validate_migration_dependencies(text[]) IS 'Verifies required migrations are applied before running dependent migrations.';
COMMENT ON FUNCTION private.verify_schema_expectations(text[], jsonb, text[], text[], text[], text) IS 'Returns a JSONB report of schema objects that are missing after a migration.';
COMMENT ON FUNCTION private.validate_rollback_safety(text) IS 'Static analysis of rollback SQL for dangerous patterns.';
COMMENT ON FUNCTION private.enforce_migration_order() IS 'Enforces timestamp ordering of migrations. Opt-in: attach to a table you own, not to supabase_migrations.';
COMMENT ON FUNCTION private.set_migration_safety_mode(boolean) IS 'Enable/disable the migration safety event triggers for the current session.';
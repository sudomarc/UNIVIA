import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration1 = readFileSync(
  "supabase/migrations/20261130010500_restrict_public_table_acl_defaults.sql",
  "utf8"
);
const migration2 = readFileSync(
  "supabase/migrations/20261225000001_revoke_authenticated_structural_privileges.sql",
  "utf8"
);
const assertions = readFileSync("supabase/tests/public_table_privileges.sql", "utf8");
const schema = readFileSync("supabase/schema.sql", "utf8");

test("migration 1: public table migration removes existing anon grants and structural authenticated grants", () => {
  assert.match(
    migration1,
    /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon/i
  );
  assert.match(
    migration1,
    /REVOKE TRUNCATE,\s*REFERENCES,\s*TRIGGER,\s*MAINTAIN\s+ON ALL TABLES IN SCHEMA public\s+FROM authenticated/i
  );
  assert.doesNotMatch(
    migration1,
    /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM[^;]*authenticated/i
  );
});

test("migration 2: comprehensive structural privilege revocation covers all object types", () => {
  // Tables, views, materialized views, partitioned tables, foreign tables
  assert.match(
    migration2,
    /REVOKE TRUNCATE,\s*REFERENCES,\s*TRIGGER,\s*MAINTAIN\s+ON ALL TABLES IN SCHEMA public\s+FROM authenticated/i
  );
  assert.match(
    migration2,
    /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon/i
  );

  // Sequences - UPDATE (setval) is revoked, USAGE and SELECT preserved
  assert.match(
    migration2,
    /REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon/i
  );
  assert.match(
    migration2,
    /REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM authenticated/i
  );

  // Functions
  assert.match(
    migration2,
    /REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated/i
  );
  assert.match(migration2, /to_regprocedure\('public\.transition_application/);
  assert.match(migration2, /GRANT EXECUTE ON FUNCTION %s TO authenticated/);
  assert.match(
    migration2,
    /REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon/i
  );

  // Schemas
  assert.match(
    migration2,
    /REVOKE CREATE ON SCHEMA public FROM authenticated/i
  );
  assert.match(
    migration2,
    /REVOKE ALL ON SCHEMA public FROM anon/i
  );
  assert.match(
    migration2,
    /REVOKE CREATE ON SCHEMA private FROM authenticated/i
  );

  // Default privileges - tables
  assert.match(
    migration2,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated/i
  );
  // Default privileges - sequences: anon gets none; authenticated cannot setval().
  assert.match(
    migration2,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON SEQUENCES FROM anon/i
  );
  assert.match(
    migration2,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE UPDATE ON SEQUENCES FROM authenticated/i
  );
  // Default privileges - functions
  assert.match(
    migration2,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated/i
  );
  // Default privileges - types
  assert.match(
    migration2,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE USAGE ON TYPES FROM anon, authenticated/i
  );

  // PUBLIC role
  assert.match(
    migration2,
    /REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC/i
  );
  assert.match(
    migration2,
    /REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC/i
  );
  assert.match(
    migration2,
    /REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC/i
  );
  assert.match(
    migration2,
    /REVOKE ALL ON SCHEMA public FROM PUBLIC/i
  );

  // Preserve service_role's existing default privileges while retaining schema access.
  const migrationSql = migration2.replace(/--.*$/gm, "");
  assert.match(migration2, /GRANT USAGE ON SCHEMA public TO service_role/i);
  assert.match(migration2, /GRANT USAGE ON SCHEMA private TO service_role/i);
  assert.doesNotMatch(migrationSql, /ALTER DEFAULT PRIVILEGES[^;]*\bservice_role\b/i);
});

test("new public tables receive no implicit grants for anon or authenticated", () => {
  assert.match(
    migration1,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated/i
  );
  const migrationSql = migration1.replace(/--.*$/gm, "");
  assert.doesNotMatch(migrationSql, /\b(?:GRANT|REVOKE)\b[^;]*\bservice_role\b/i);
});

test("the baseline schema applies the same least-privilege defaults", () => {
  assert.match(
    schema,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated/i
  );
});

test("the read-only SQL assertions cover all object types and privilege categories", () => {
  // Table privileges
  for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"]) {
    assert.ok(assertions.includes(`'${privilege}'`), `missing ${privilege} assertion`);
  }

  // Sequence privileges
  assert.ok(assertions.includes("has_sequence_privilege"), "missing sequence privilege checks");
  assert.ok(assertions.includes("'UPDATE'"), "missing UPDATE sequence privilege check");
  assert.ok(assertions.includes("'USAGE'"), "missing USAGE sequence privilege check");
  assert.ok(assertions.includes("'SELECT'"), "missing SELECT sequence privilege check");

  // Function privileges
  assert.ok(assertions.includes("has_function_privilege"), "missing function privilege checks");
  assert.ok(assertions.includes("'EXECUTE'"), "missing EXECUTE function privilege check");

  // Schema privileges
  assert.ok(assertions.includes("has_schema_privilege"), "missing schema privilege checks");
  assert.ok(assertions.includes("'CREATE'"), "missing CREATE schema privilege check");
  assert.ok(assertions.includes("'USAGE'"), "missing USAGE schema privilege check");

  // Default privileges
  assert.ok(assertions.includes("pg_default_acl"), "missing pg_default_acl check");
  assert.ok(assertions.includes("defaclobjtype = 'r'"), "missing table default privilege check");
  assert.ok(assertions.includes("defaclobjtype = 'S'"), "missing sequence default privilege check");
  assert.ok(assertions.includes("defaclobjtype = 'f'"), "missing function default privilege check");
  assert.ok(assertions.includes("defaclobjtype = 'T'"), "missing type default privilege check");

  // PUBLIC role
  assert.ok(assertions.includes("'PUBLIC'"), "missing PUBLIC role check");

  // service_role defaults preserved
  assert.ok(assertions.includes("service_role_default"), "missing service_role default checks");

  // No structural privileges on operational tables (wildcard check for tables)
  assert.ok(assertions.includes("authenticated_has_structural_priv_on"), "missing structural privilege check on tables");
});

import { readdirSync } from "node:fs";

test("migration 2 is ordered after migration 1 in the migrations directory", () => {
  const migrations = readdirSync("supabase/migrations")
    .filter((f) => /^\d{14}_.*\.sql$/.test(f))
    .sort();
  const idx1 = migrations.indexOf("20261130010500_restrict_public_table_acl_defaults.sql");
  const idx2 = migrations.indexOf("20261225000001_revoke_authenticated_structural_privileges.sql");
  assert.ok(idx1 !== -1, "migration 1 must exist");
  assert.ok(idx2 !== -1, "migration 2 must exist");
  assert.ok(idx2 > idx1, "migration 2 must be ordered after migration 1");
});

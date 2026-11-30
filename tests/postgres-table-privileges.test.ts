import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261130010500_restrict_public_table_acl_defaults.sql",
  "utf8"
);
const assertions = readFileSync("supabase/tests/public_table_privileges.sql", "utf8");
const schema = readFileSync("supabase/schema.sql", "utf8");

test("public table migration removes existing anon grants and structural authenticated grants", () => {
  assert.match(
    migration,
    /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon/i
  );
  assert.match(
    migration,
    /REVOKE TRUNCATE,\s*REFERENCES,\s*TRIGGER,\s*MAINTAIN\s+ON ALL TABLES IN SCHEMA public\s+FROM authenticated/i
  );
  assert.doesNotMatch(
    migration,
    /REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM[^;]*authenticated/i
  );
});

test("new public tables receive no implicit grants for anon or authenticated", () => {
  assert.match(
    migration,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated/i
  );
  const migrationSql = migration.replace(/--.*$/gm, "");
  assert.doesNotMatch(migrationSql, /\b(?:GRANT|REVOKE)\b[^;]*\bservice_role\b/i);
});

test("the baseline schema applies the same least-privilege defaults", () => {
  assert.match(
    schema,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated/i
  );
});

test("the read-only SQL assertions cover anon, structural privileges, defaults and preserved DML", () => {
  for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"]) {
    assert.ok(assertions.includes(`'${privilege}'`), `missing ${privilege} assertion`);
  }
  assert.match(assertions, /pg_default_acl/);
  assert.match(assertions, /authenticated_dml_grants_changed/);
  assert.match(assertions, /client_table_default_privileges_must_be_empty_in_public/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261210000000_finance_accountant_only_rls.sql",
  "utf8"
);

const policies = [
  "finance roles manage payments",
  "finance roles manage expenses",
];

test("payments and expenses RLS policies are tenant-scoped and limited to the accountant role", () => {
  for (const name of policies) {
    const marker = `create policy "${name}"`;
    const start = migration.indexOf(marker);
    assert.notEqual(start, -1, name + " policy must be recreated");

    const end = migration.indexOf(";", start);
    assert.notEqual(end, -1, name + " policy statement must be terminated");
    const statement = migration.slice(start, end + 1);

    assert.match(statement, /private\\.current_school_id\\(\\)/, name + " must be tenant-scoped");
    assert.match(statement, /private\\.current_school_role\\(\\)\\)\\s*=\\s*'accountant'/, name + " must require accountant");
    assert.doesNotMatch(statement, /'director'|'admin'|'registrar'|'teacher'/, name + " must not grant other school roles");
    assert.doesNotMatch(statement, /private\\.is_platform_admin\\(\\)/, name + " must not add a platform bypass");
  }
});

test("finance RLS migration replaces permissive policies with a single accountant-only policy per table", () => {
  assert.match(migration.trimStart(), /^--[\\s\\S]*?begin;/);
  for (const legacyPolicy of [
    "admin full access payments",
    "operational access payments",
    "school scoped access payments",
    "finance roles read payments",
    "finance roles manage payments",
    "admin full access expenses",
    "operational access expenses",
    "school scoped access expenses",
    "finance roles read expenses",
    "finance roles manage expenses",
  ]) {
    assert.ok(migration.includes(`drop policy if exists "${legacyPolicy}"`), legacyPolicy);
  }
  assert.match(migration.trimEnd(), /commit;$/);
});

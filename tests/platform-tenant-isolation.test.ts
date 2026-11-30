import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261130011800_block_platform_dev_tenant_rls_bypass.sql",
  "utf8"
).replace(/--.*$/gm, "");
const assertions = readFileSync("supabase/tests/platform_role_tenant_isolation.sql", "utf8");
const auth = readFileSync("src/lib/auth.ts", "utf8");
const accountAccess = readFileSync("src/lib/account-access.ts", "utf8");
const schoolAccess = readFileSync("src/lib/school-access.ts", "utf8");
const platformAccess = readFileSync("src/lib/platform-access.ts", "utf8");
const tenantDashboard = readFileSync("src/app/[slug]/dashboard/page.tsx", "utf8");
const schoolShell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");

test("platform DEV cannot bypass tenant RLS", () => {
  assert.ok(migration.includes("create or replace function private.is_platform_admin()"));
  assert.ok(migration.includes("  select false"));
  assert.ok(migration.includes("no direct tenant RLS bypass"));
});

test("all SQL tenant resolvers reject identities registered as platform DEV", () => {
  for (const fn of ["current_school_id", "current_school_role", "current_teacher_id"]) {
    const start = migration.indexOf("create or replace function private." + fn + "()");
    assert.notEqual(start, -1, "missing function " + fn);
    const end = migration.indexOf("$$;", start);
    assert.notEqual(end, -1, "missing function terminator " + fn);
    const definition = migration.slice(start, end);
    assert.ok(definition.includes("not exists"));
    assert.ok(definition.includes("r.role = 'dev'"));
  }
});

test("read-only SQL assertions cover the platform bypass and all tenant resolvers", () => {
  for (const fn of ["is_platform_admin", "current_school_id", "current_school_role", "current_teacher_id"]) {
    assert.ok(assertions.includes("private." + fn + "()"), "missing SQL assertion for " + fn);
  }
  assert.ok(assertions.includes("platform_dev_must_not_bypass_tenant_rls"));
});

test("legacy school guard denies platform DEV and unassigned users after membership migration", () => {
  assert.ok(auth.includes('if (roleRow?.role === "dev")'));
  assert.ok(!auth.includes("Only users without a school membership keep the old platform ADMIN access."));
  assert.ok(accountAccess.includes("if (!membership) return null;"));
  assert.ok(schoolAccess.includes("const role = resolveTenantRole("));
  assert.ok(platformAccess.includes('account.role !== "dev"'));
});

test("the SQL migration changes only authorization functions and performs no data writes", () => {
  const lowerMigration = migration.toLowerCase();
  assert.ok(!lowerMigration.includes("insert into public."));
  assert.ok(!lowerMigration.includes("update public."));
  assert.ok(!lowerMigration.includes("delete from public."));
  assert.ok(migration.includes("begin;"));
  assert.ok(migration.includes("commit;"));
});


test("school dashboard and shell do not expose a platform DEV role", () => {
  assert.ok(!tenantDashboard.includes('role === "dev"'));
  assert.ok(!schoolShell.includes('dev: "Super administrateur"'));
});

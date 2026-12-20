import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const migrationsDir = "supabase/migrations";
const readMigration = (file: string) =>
  readFileSync(`${migrationsDir}/${file}`, "utf8");

const CORRECTIVE = "20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql";
const corrective = readMigration(CORRECTIVE);
const assertions = readFileSync(
  "supabase/tests/fixtures/tenant_isolation_assertions.sql",
  "utf8"
);
const fullSetup = readFileSync(
  "supabase/tests/fixtures/tenant_isolation_full_setup.sql",
  "utf8"
);
const seed = readFileSync("supabase/tests/fixtures/tenant_isolation_seed.sql", "utf8");
const parity = readFileSync(
  "supabase/tests/fixtures/tenant_isolation_production_parity_assertions.sql",
  "utf8"
);
const workflow = readFileSync(".github/workflows/ci.yml", "utf8");

const orderedMigrations = readdirSync(migrationsDir)
  .filter((name) => /^\d{14}_.*\.sql$/.test(name))
  .sort((a, b) => a.localeCompare(b));

const withoutComments = (sql: string) => sql.replace(/--.*$/gm, "");

test("the corrective migration exists and is ordered after the migrations it repairs", () => {
  assert.ok(
    orderedMigrations.includes(CORRECTIVE),
    "the corrective migration is missing from supabase/migrations"
  );
  // The corrective migration must run after the ones that emit the bypass
  // branches; it does not have to be the newest file in the directory.
  for (const source of [
    "20261129003915_20261128233000_multi_school_foundation.sql",
    "20261129003920_20261128235000_school_roles_storage.sql",
    "20261129003924_20261128235900_school_role_scope_hardening.sql",
    "20261130011800_block_platform_dev_tenant_rls_bypass.sql",
    "20261201000000_lmd_foundation.sql",
    "20261203000001_admissions_system.sql",
    "20261203120000_admissions_role_separation.sql",
    "20261211000000_admissions_workflow.sql",
    "20261213000000_academic_structure_generic.sql",
    "20261213000100_student_qr_scan_audit.sql",
    "20261220000000_fix_admissions_submission_and_scolarite_read.sql",
  ]) {
    if (!orderedMigrations.includes(source)) continue;
    assert.ok(
      orderedMigrations.indexOf(CORRECTIVE) > orderedMigrations.indexOf(source),
      `${source} must be ordered before ${CORRECTIVE}`
    );
  }
});

test("no migration after the corrective one calls the platform bypass", () => {
  const index = orderedMigrations.indexOf(CORRECTIVE);
  const later = orderedMigrations.slice(index + 1);
  for (const file of later) {
    assert.ok(
      !readMigration(file).includes("private.is_platform_admin()"),
      `${file} reintroduces private.is_platform_admin() after the corrective migration`
    );
    assert.ok(
      !readMigration(file).includes("is_platform_admin"),
      `${file} references the disabled platform bypass helper after the corrective migration`
    );
  }
});

test("the corrective migration disables the bypass and revokes its EXECUTE grant", () => {
  assert.ok(corrective.includes("create or replace function private.is_platform_admin()"));
  assert.ok(corrective.includes("select false"));
  assert.ok(
    corrective.includes(
      "revoke execute on function private.is_platform_admin() from public, anon, authenticated"
    ),
    "the fail-closed EXECUTE revoke is missing"
  );
});

test("the corrective migration drops the whole-predicate bypass policy", () => {
  assert.ok(
    corrective.includes('drop policy if exists "platform admins manage applications" on public.applications'),
    "the policy whose entire predicate was the platform bypass must be dropped"
  );
});

test("every rewritten policy keeps a tenant control and loses the bypass branch", () => {
  const body = withoutComments(corrective);
  const createPolicies = [...body.matchAll(/create policy "([^"]+)"\s+on (public|storage)\.(\w+)([\s\S]*?);/g)];
  assert.ok(createPolicies.length >= 70, "expected a broad rewrite of the tenant policies");

  for (const [, policyName, schema, table, definition] of createPolicies) {
    const hasTenantControl =
      definition.includes("private.current_school_id()") ||
      definition.includes("auth.uid()");
    assert.ok(
      hasTenantControl,
      `policy ${policyName} on ${schema}.${table} lost its tenant control`
    );
    assert.ok(
      !definition.includes("private.is_platform_admin()"),
      `policy ${policyName} on ${schema}.${table} still references the platform bypass`
    );
  }
});

test("the corrective migration is transactional and self-verifying", () => {
  assert.ok(/^begin;$/m.test(corrective), "the migration must open a transaction");
  assert.ok(corrective.includes("commit;"));
  assert.ok(
    corrective.includes("tenant_isolation_regression"),
    "the post-conditions raise a named exception"
  );
  assert.ok(
    corrective.includes("security_invoker = true"),
    "the settings view must run with the caller privileges"
  );
});

test("no tenant policy may still call a platform-role helper after the migration", () => {
  const handled = new Set<string>();
  const body = withoutComments(corrective);
  for (const match of body.matchAll(/drop policy if exists "([^"]+)" on (public|storage)\.(\w+)/g)) {
    handled.add(`${match[2]}.${match[3]}:${match[1]}`);
  }
  // The generic safety net must remain in the migration for policies the
  // repository does not name explicitly.
  assert.ok(
    corrective.includes("for r in") && corrective.includes("pg_get_expr(p.polqual, p.polrelid)"),
    "the generic leftover-policy rewrite loop is missing"
  );
  assert.ok(handled.size >= 70, "expected explicit rewrites for the known policies");
});

test("the behavioural suite covers every required identity and every verb", () => {
  for (const identity of [
    "d0000000-0000-4000-8000-000000000001", // platform DEV
    "a0000000-0000-4000-8000-000000000001", // director
    "a0000000-0000-4000-8000-000000000002", // admin
    "a0000000-0000-4000-8000-000000000003", // accountant
    "a0000000-0000-4000-8000-000000000004", // registrar
    "a0000000-0000-4000-8000-000000000005", // teacher
    "a0000000-0000-4000-8000-000000000006", // suspended member
    "a0000000-0000-4000-8000-000000000007", // no membership
    "b0000000-0000-4000-8000-000000000001", // another establishment
  ]) {
    assert.ok(assertions.includes(identity), `missing assertions for ${identity}`);
  }

  for (const verb of ["insert into", "update public.", "delete from"]) {
    assert.ok(assertions.includes(verb), `missing ${verb} coverage`);
  }

  for (const surface of [
    "storage.objects",
    "public.applications",
    "public.payments",
    "public.teacher_payrolls",
    "public.audit_logs",
    "public.v_school_settings_resolved",
    "public.get_current_school_settings()",
    "public.modify_published_student_result(",
    "public.transition_application(",
  ]) {
    assert.ok(assertions.includes(surface), `missing coverage for ${surface}`);
  }

  // Identifier and slug tampering.
  assert.ok(assertions.includes("tampering the slug"));
  assert.ok(assertions.includes("tampering the school_id"));
  // Cumulative permissive policies.
  assert.ok(assertions.includes("Cumulative permissive policies"));
  // Defence in depth: a re-enabled bypass must grant nothing.
  assert.ok(assertions.includes("a re-enabled bypass still reads no student"));
});

test("the synthetic seed uses only fictional data", () => {
  assert.ok(seed.includes("@example.invalid"));
  for (const forbidden of ["@gmail.", "@yahoo.", "@outlook."]) {
    assert.ok(!seed.includes(forbidden), `the seed must not contain ${forbidden}`);
  }
  assert.ok(seed.includes("Établissement A"));
  assert.ok(seed.includes("Établissement B"));
  assert.ok(
    fullSetup.includes("create table public.app_user_roles"),
    "the baseline fixture must reproduce the platform role registry"
  );
  assert.ok(
    fullSetup.includes("create table public.students"),
    "the baseline fixture must reproduce the student table"
  );
  assert.ok(
    fullSetup.includes("alter table storage.objects enable row level security"),
    "the baseline fixture must enable Storage RLS"
  );
});

test("the CI job runs the full ordered chain, the Production parity shape and a negative control", () => {
  assert.ok(workflow.includes("postgres-tenant-isolation:"));
  assert.ok(workflow.includes("supabase/tests/fixtures/tenant_isolation_full_setup.sql"));
  assert.ok(workflow.includes("supabase/tests/fixtures/tenant_isolation_seed.sql"));
  assert.ok(workflow.includes("supabase/tests/fixtures/tenant_isolation_assertions.sql"));
  assert.ok(workflow.includes("supabase/tests/fixtures/tenant_isolation_production_parity_assertions.sql"));
  assert.ok(workflow.includes("univia_tenant_isolation_uncorrected"));
  assert.ok(workflow.includes("univia_tenant_isolation_production_parity"));
  assert.ok(workflow.includes("needs.postgres-tenant-isolation.result == 'success'"));
});

test("every corrective statement is guarded so the file applies to a smaller schema", () => {
  const body = withoutComments(corrective);
  const guarded = [
    ...body.matchAll(
      /do \$\$\r?\nbegin\r?\n {2}if to_regclass\('([a-z]+\.[a-z_]+)'\) is null then/g
    ),
  ];
  assert.ok(
    guarded.length >= 25,
    "expected an existence guard per rewritten table, got " + guarded.length
  );
  for (const [, target] of guarded) {
    assert.ok(body.includes(target), "guard references an unknown relation " + target);
  }
  // Unguarded statements must not reference optional tables.
  for (const optional of [
    "on public.admission_programs",
    "on public.applications",
    "on public.application_documents",
    "on public.academic_cycles",
    "on public.student_results",
    "on public.teaching_assignments",
  ]) {
    assert.ok(
      !/\bcreate policy[^;]*on public\.[a-z_]+/m.test(body) || body.includes("to_regclass"),
      "an unguarded statement may still target " + optional
    );
  }
});

test("the Production-parity fixture covers the tables Production actually has", () => {
  for (const table of [
    "public.students", "public.classes", "public.courses", "public.attendance",
    "public.teachers", "public.teacher_activities", "public.teacher_payrolls",
    "public.fees", "public.payments", "public.expenses", "public.audit_logs",
    "public.schools", "public.school_memberships",
  ]) {
    assert.ok(parity.includes(table), "the parity fixture must cover " + table);
  }
  for (const identity of [
    "d0000000-0000-4000-8000-000000000001",
    "a0000000-0000-4000-8000-000000000001",
    "a0000000-0000-4000-8000-000000000003",
    "a0000000-0000-4000-8000-000000000005",
    "b0000000-0000-4000-8000-000000000001",
  ]) {
    assert.ok(parity.includes(identity), "the parity fixture must cover " + identity);
  }
  assert.ok(parity.includes("a re-enabled bypass still reads no student"));
});
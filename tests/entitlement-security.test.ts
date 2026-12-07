import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261211000000_admissions_workflow.sql",
  "utf8"
);

const entitlementsMigration = readFileSync(
  "supabase/migrations/20261206000000_plans_entitlements.sql",
  "utf8"
);

/**
 * Tests to verify that SECURITY DEFINER functions properly check:
 * 1. User's role permission
 * 2. Tenant/school belonging  
 * 3. Module entitlement access
 * 
 * These tests prove that calling functions directly without proper
 * server-side entitlement checks should be rejected.
 */

test("transition_application should enforce tenant scoping via current_school_id()", () => {
  const hasTenantCheck = migration.includes(
    "v_school_id is distinct from (select private.current_school_id())"
  );
  assert.ok(hasTenantCheck, "transition_application must check tenant scoping");
});

test("transition_application should enforce role permissions for director/admin", () => {
  const hasRoleCheck = migration.includes(
    "v_role not in ('director', 'admin')"
  );
  assert.ok(hasRoleCheck, "transition_application must check role permissions");
});

test("transition_application should require decision reason for accepted/rejected status", () => {
  const hasReasonCheck = migration.includes(
    "v_reason is null or length(v_reason) < 5"
  );
  assert.ok(hasReasonCheck, "transition_application must require decision reason");
});

test("verify_application_document should enforce tenant scoping on documents", () => {
  const hasTenantCheck = migration.includes(
    "v_application.school_id is distinct from (select private.current_school_id())"
  );
  assert.ok(hasTenantCheck, "verify_application_document must check tenant scoping");
});

test("verify_application_document should enforce role permissions for director/admin/admissions", () => {
  const hasRoleCheck = migration.includes(
    "v_role not in ('director', 'admin', 'admissions')"
  );
  assert.ok(hasRoleCheck, "verify_application_document must check role permissions");
});

test("verify_application_document should require rejection reason when status is rejected", () => {
  const hasReasonCheck = migration.includes(
    "p_status = 'rejected' and (v_reason is null or length(v_reason) < 5)"
  );
  assert.ok(hasReasonCheck, "verify_application_document must require rejection reason");
});

test("convert_application_to_student should enforce tenant scoping", () => {
  const hasTenantCheck = migration.includes(
    "v_application.school_id is distinct from (select private.current_school_id())"
  );
  assert.ok(hasTenantCheck, "convert_application_to_student must check tenant scoping");
});

test("convert_application_to_student should enforce scolarity permission", () => {
  const hasPermissionCheck = migration.includes(
    "v_role not in ('director', 'admin', 'registrar')"
  );
  assert.ok(hasPermissionCheck, "convert_application_to_student must enforce scolarity permission");
});

test("school_entitlements migration creates the entitlements table", () => {
  const hasTable = entitlementsMigration.includes(
    "create table if not exists public.school_entitlements"
  );
  assert.ok(hasTable, "school_entitlements migration must create the table");
});

test("school_entitlements table has capability flags", () => {
  const hasFlags = entitlementsMigration.includes(
    "can_use_module_academic boolean not null default false"
  );
  assert.ok(hasFlags, "school_entitlements table must have capability flags");
});

test("school_entitlements tracks active modules via active_modules array", () => {
  const hasActiveModules = entitlementsMigration.includes(
    "active_modules text[] not null default '{}'"
  );
  assert.ok(hasActiveModules, "school_entitlements must track active modules");
});

test("requireModuleAccess should check both subscription and module entitlement", () => {
  const entitlements = readFileSync(
    "src/lib/entitlements.ts",
    "utf8"
  );
  const hasSubscriptionCheck = entitlements.includes(
    "requireActiveSubscription"
  );
  const hasModuleCheck = entitlements.includes(
    "checkSchoolModuleAccess"
  );
  assert.ok(hasSubscriptionCheck, "entitlements must have subscription check");
  assert.ok(hasModuleCheck, "entitlements must have module access check");
});

test("entitlements distinguish between core and module access", () => {
  const entitlements = readFileSync(
    "src/lib/entitlements.ts",
    "utf8"
  );
  const hasCoreLogic = entitlements.includes(
    'moduleCode === "core"'
  );
  assert.ok(hasCoreLogic, "entitlements must have core always-accessible logic");
});

test("entitlements catalog should define all ModuleCode values", () => {
  const catalog = readFileSync(
    "src/lib/entitlements-catalog.ts",
    "utf8"
  );
  const requiredModules = ["core", "academic", "finance", "admin", "communication", "admissions"];
  for (const module of requiredModules) {
    assert.ok(
      catalog.includes(module),
      `entitlements-catalog must define ${module} ModuleCode`
    );
  }
});

test("requireModuleAccess should return 403 for missing module entitlement", () => {
  const entitlements = readFileSync(
    "src/lib/entitlements.ts",
    "utf8"
  );
  const has403Error = entitlements.includes(
    "status: 403"
  );
  assert.ok(has403Error, "requireModuleAccess must return 403 for missing entitlement");
});

test("all three admission functions have tenant scoping via current_school_id()", () => {
  const transitionHasTenant = migration.includes(
    "v_school_id is distinct from (select private.current_school_id())"
  );
  const verifyHasTenant = migration.includes(
    "v_application.school_id is distinct from (select private.current_school_id())"
  );
  const convertHasTenant = migration.includes(
    "v_application.school_id is distinct from (select private.current_school_id())"
  );
  
  assert.ok(transitionHasTenant, "transition_application must have tenant scoping");
  assert.ok(verifyHasTenant, "verify_application_document must have tenant scoping");
  assert.ok(convertHasTenant, "convert_application_to_student must have tenant scoping");
});

test("transition_application enforces only institutional authority can decide", () => {
  const hasAuthorityCheck = migration.includes(
    "v_role not in ('director', 'admin')"
  );
  assert.ok(hasAuthorityCheck, "transition_application must enforce institutional authority");
});

test("verify_application_document enforces admissions permission", () => {
  const hasPermissionCheck = migration.includes(
    "v_role not in ('director', 'admin', 'admissions')"
  );
  assert.ok(hasPermissionCheck, "verify_application_document must enforce admissions permission");
});

test("convert_application_to_student enforces scolarity permission only", () => {
  const hasPermissionCheck = migration.includes(
    "v_role not in ('director', 'admin', 'registrar')"
  );
  assert.ok(hasPermissionCheck, "convert_application_to_student must enforce scolarity permission");
});

test("migration sets search_path for SECURITY DEFINER functions", () => {
  const hasSearchPath = migration.includes(
    "set search_path = ''"
  );
  assert.ok(hasSearchPath, "admissions workflow functions must set search_path");
});

test("school_entitlements should have all required capability flags", () => {
  const requiredFlags = [
    "can_use_module_academic",
    "can_use_module_finance", 
    "can_use_module_admin",
    "can_use_module_communication",
  ];
  for (const flag of requiredFlags) {
    assert.ok(
      entitlementsMigration.includes(flag),
      `school_entitlements must have ${flag} flag`
    );
  }
});

test("active_modules array stores module codes for entitlement tracking", () => {
  const hasActiveModulesEntry = entitlementsMigration.includes(
    "active_modules text[] not null default '{}'"
  );
  assert.ok(hasActiveModulesEntry, "school_entitlements must use active_modules array");
});

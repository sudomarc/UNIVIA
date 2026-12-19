/**
 * Unit tests for tenant authorization helpers and synthetic fixtures.
 * This suite does not exercise database RLS or end-to-end routes.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { isSchoolRole, resolveTenantRole, roleCanAccess } from "../src/lib/school-permissions.ts";

/**
 * Synthetic school fixtures for deterministic tenant tests.
 */
interface SchoolFixture {
  id: string;
  name: string;
  slug: string;
  is_demo: boolean;
}

interface RoleFixture {
  userId: string;
  schoolId: string;
  role: "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions";
}

interface TestContext {
  schoolA: SchoolFixture;
  schoolB: SchoolFixture;
  rolesA: RoleFixture[];
  rolesB: RoleFixture[];
  devUser: { userId: string };
}

/**
 * Deterministic UUID generator for reproducible fixtures.
 * Uses a simple hash to generate 32 hex chars, then formats as UUID v4.
 */
function deterministicUUID(seed: string, context: string): string {
  let hash = 0;
  const input = seed + context;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i);
    hash |= 0;
  }
  // Use unsigned 32-bit to ensure positive
  const u32 = hash >>> 0;
  // Generate enough hex by expanding the hash
  let hex = u32.toString(16).padStart(8, "0");
  // Repeat/mix to get 32 chars deterministically
  const mix = (u32 * 0x9e3779b9) >>> 0;
  hex += mix.toString(16).padStart(8, "0");
  const mix2 = (mix * 0x9e3779b9) >>> 0;
  hex += mix2.toString(16).padStart(8, "0");
  const mix3 = (mix2 * 0x9e3779b9) >>> 0;
  hex += mix3.toString(16).padStart(8, "0");
  // Now we have 32 chars, format as UUID v4
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(12, 15)}-8${hex.slice(15, 18)}-${hex.slice(18, 30)}`;
}

const SEED = "univia-tenant-fixtures-2026";

function generateTestContext(): TestContext {
  const schoolA: SchoolFixture = {
    id: deterministicUUID(SEED, "school-a"),
    name: "Université Alpha",
    slug: "universite-alpha",
    is_demo: false,
  };

  const schoolB: SchoolFixture = {
    id: deterministicUUID(SEED, "school-b"),
    name: "Institut Beta",
    slug: "institut-beta",
    is_demo: false,
  };

  const schoolRoles = ["director", "admin", "accountant", "registrar", "teacher", "admissions"] as const;

  const rolesA: RoleFixture[] = schoolRoles.map((role) => ({
    userId: deterministicUUID(SEED, `user-${schoolA.slug}-${role}`),
    schoolId: schoolA.id,
    role,
  }));

  const rolesB: RoleFixture[] = schoolRoles.map((role) => ({
    userId: deterministicUUID(SEED, `user-${schoolB.slug}-${role}`),
    schoolId: schoolB.id,
    role,
  }));

  return {
    schoolA,
    schoolB,
    rolesA,
    rolesB,
    devUser: { userId: deterministicUUID(SEED, "dev-user") },
  };
}

test("synthetic schools and users use distinct identifiers", () => {
  const ctx = generateTestContext();

  assert.notEqual(ctx.schoolA.id, ctx.schoolB.id);
  assert.notEqual(ctx.schoolA.slug, ctx.schoolB.slug);

  // All user IDs must be unique across both schools
  const allUserIds = [...ctx.rolesA, ...ctx.rolesB].map((r) => r.userId);
  const uniqueUserIds = new Set(allUserIds);
  assert.equal(uniqueUserIds.size, allUserIds.length);

  // Dev user must be distinct from all school users
  assert.ok(!allUserIds.includes(ctx.devUser.userId));
});

test("synthetic schools contain one fixture user per school role", () => {
  const ctx = generateTestContext();

  const roles = ["director", "admin", "accountant", "registrar", "teacher", "admissions"] as const;

  for (const school of [ctx.schoolA, ctx.schoolB]) {
    const schoolRoleUsers = school === ctx.schoolA ? ctx.rolesA : ctx.rolesB;

    for (const role of roles) {
      const usersWithRole = schoolRoleUsers.filter((r) => r.role === role);
      assert.equal(usersWithRole.length, 1, `${school.name} should have exactly one ${role}`);
      assert.equal(usersWithRole[0].schoolId, school.id);
    }
  }
});

test("synthetic role fixtures point only to their own school", () => {
  const ctx = generateTestContext();

  // Verify no role from school A references school B
  for (const role of ctx.rolesA) {
    assert.equal(role.schoolId, ctx.schoolA.id);
    assert.notEqual(role.schoolId, ctx.schoolB.id);
  }

  for (const role of ctx.rolesB) {
    assert.equal(role.schoolId, ctx.schoolB.id);
    assert.notEqual(role.schoolId, ctx.schoolA.id);
  }
});

test("platform DEV is not a school role and cannot resolve a school membership", () => {
  const ctx = generateTestContext();

  assert.ok(ctx.devUser.userId);
  assert.equal(isSchoolRole("dev"), false);
  assert.equal(resolveTenantRole("dev", null, ctx.schoolA.slug), null);
  assert.equal(resolveTenantRole("dev", ctx.schoolA.slug, ctx.schoolA.slug), null);
});

test("synthetic fixture generation is deterministic", () => {
  const ctx1 = generateTestContext();
  const ctx2 = generateTestContext();

  assert.equal(ctx1.schoolA.id, ctx2.schoolA.id);
  assert.equal(ctx1.schoolB.id, ctx2.schoolB.id);
  assert.equal(ctx1.rolesA.map(r => r.userId).join(","), ctx2.rolesA.map(r => r.userId).join(","));
});

test("synthetic fixtures contain no real personal identifiers", () => {
  const ctx = generateTestContext();

  // All names are institutional, not personal
  assert.match(ctx.schoolA.name, /^Université|^Institut/);
  assert.match(ctx.schoolB.name, /^Université|^Institut/);

  // All user IDs are UUIDs, not emails or personal identifiers
  for (const role of [...ctx.rolesA, ...ctx.rolesB]) {
    assert.match(role.userId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  }
});

test("tenant helper accepts only an active role for its matching school", () => {
  const ctx = generateTestContext();

  for (const role of ctx.rolesA) {
    assert.equal(resolveTenantRole(role.role, ctx.schoolA.slug, ctx.schoolA.slug), role.role);
    assert.equal(resolveTenantRole(role.role, ctx.schoolA.slug, ctx.schoolB.slug), null);
  }
  for (const role of ctx.rolesB) {
    assert.equal(resolveTenantRole(role.role, ctx.schoolB.slug, ctx.schoolB.slug), role.role);
    assert.equal(resolveTenantRole(role.role, ctx.schoolB.slug, ctx.schoolA.slug), null);
  }
});

test("real role capabilities keep school roles separate from platform DEV", () => {
  assert.equal(roleCanAccess("director", "school_read"), true);
  assert.equal(roleCanAccess("accountant", "finance_read"), true);
  assert.equal(roleCanAccess("registrar", "academic_write"), true);
  assert.equal(roleCanAccess("teacher", "teacher_workspace"), true);
  assert.equal(isSchoolRole("dev"), false);
  assert.equal(resolveTenantRole("dev", null, "universite-alpha"), null);
});
test("student portal account is not a staff school role, even in its own school", () => {
  assert.equal(isSchoolRole("student"), false);
  assert.equal(resolveTenantRole("student", "principal", "principal"), null);
  assert.equal(resolveTenantRole("student", "principal", "autre-ecole"), null);
});

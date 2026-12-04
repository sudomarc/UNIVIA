import test from "node:test";
import assert from "node:assert/strict";
import {
  canAssignSchoolMemberRole,
  canManageSchoolMembers,
  classifySchoolMembershipConflict,
  invitationFailureCode,
  resolveSchoolMembership,
  type SchoolMembershipRecord,
} from "../src/lib/school-membership-policy.ts";

const schoolA = "school-a";
const schoolB = "school-b";

function membership(
  school_id: string,
  role = "teacher",
  status = "active",
): SchoolMembershipRecord {
  return { school_id, role, status };
}

test("only director and admin manage their school team", () => {
  assert.equal(canManageSchoolMembers("director"), true);
  assert.equal(canManageSchoolMembers("admin"), true);
  assert.equal(canManageSchoolMembers("accountant"), false);
  assert.equal(canManageSchoolMembers("registrar"), false);
  assert.equal(canManageSchoolMembers("teacher"), false);
  assert.equal(canManageSchoolMembers("dev"), false);
  assert.equal(canManageSchoolMembers(null), false);
});

test("director can assign every school role except another director", () => {
  for (const role of ["admin", "accountant", "registrar", "teacher", "admissions"]) {
    assert.equal(canAssignSchoolMemberRole("director", role), true);
  }
  assert.equal(canAssignSchoolMemberRole("director", "director"), false);
});

test("admin can assign only delegated non-privileged roles", () => {
  for (const role of ["accountant", "registrar", "teacher", "admissions"]) {
    assert.equal(canAssignSchoolMemberRole("admin", role), true);
  }
  assert.equal(canAssignSchoolMemberRole("admin", "director"), false);
  assert.equal(canAssignSchoolMemberRole("admin", "admin"), false);
  assert.equal(canAssignSchoolMemberRole("teacher", "accountant"), false);
});

test("membership classifier accepts an unassigned Auth identity", () => {
  assert.deepEqual(classifySchoolMembershipConflict([], schoolA), { kind: "none" });
});

test("membership classifier detects a repeated invitation to the same school", () => {
  const existing = membership(schoolA, "registrar");
  assert.deepEqual(classifySchoolMembershipConflict([existing], schoolA), {
    kind: "same_school",
    membership: existing,
  });
});

test("membership classifier rejects an identity already assigned to another school", () => {
  const existing = membership(schoolB);
  assert.deepEqual(classifySchoolMembershipConflict([existing], schoolA), {
    kind: "other_school",
    memberships: [existing],
  });
});

test("Auth invitation errors distinguish an existing identity from delivery failure", () => {
  assert.equal(invitationFailureCode("User already registered"), "compte_existant");
  assert.equal(invitationFailureCode("SMTP unavailable"), "invitation_impossible");
  assert.equal(invitationFailureCode(null), "invitation_impossible");
});

test("an active school membership resolves only to its existing school role", () => {
  const active = membership(schoolA, "accountant");
  const resolved = resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: active,
  });
  assert.deepEqual(resolved, { kind: "school_member", membership: active });
});

test("suspended memberships deny access; reactivation restores the same membership role", () => {
  assert.deepEqual(resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: membership(schoolA, "teacher", "suspended"),
  }), { kind: "denied" });

  assert.deepEqual(resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: membership(schoolA, "teacher", "active"),
  }), {
    kind: "school_member",
    membership: membership(schoolA, "teacher", "active"),
  });
});

test("missing and non-active memberships deny school access", () => {
  assert.deepEqual(resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: null,
  }), { kind: "denied" });
  assert.deepEqual(resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: membership(schoolA, "teacher", "pending"),
  }), { kind: "denied" });
});

test("platform DEV is separate from school membership and requires an active platform role", () => {
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "dev",
    platformRoleActive: true,
    membership: null,
  }), { kind: "platform_dev" });
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "dev",
    platformRoleActive: false,
    membership: membership(schoolA),
  }), { kind: "denied" });
});

test("legacy ADMIN fallback is limited to a genuinely missing membership table", () => {
  for (const code of ["PGRST205", "42P01"]) {
    assert.deepEqual(resolveSchoolMembership({
      platformRole: "admin",
      platformRoleActive: true,
      membership: null,
      membershipErrorCode: code,
    }), { kind: "legacy_admin" });
  }
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "admin",
    platformRoleActive: false,
    membership: null,
    membershipErrorCode: "PGRST205",
  }), { kind: "denied" });
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "teacher",
    platformRoleActive: true,
    membership: null,
    membershipErrorCode: "PGRST205",
  }), { kind: "denied" });
});

test("transient membership database errors fail closed", () => {
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "admin",
    platformRoleActive: true,
    membership: null,
    membershipErrorCode: "42501",
  }), { kind: "denied" });
});

test("an explicit suspended membership cannot fall back to legacy admin access", () => {
  assert.deepEqual(resolveSchoolMembership({
    platformRole: "admin",
    platformRoleActive: true,
    membership: membership(schoolA, "teacher", "suspended"),
    membershipErrorCode: "PGRST205",
  }), { kind: "denied" });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canGuardianSee,
  guardianPortalEnabled,
  guardianVisibleStudents,
  type GuardianLink,
} from "../src/lib/guardian-portal.ts";

/**
 * #204 — portail parent dormant : rien n'est visible sans activation
 * explicite, validation institutionnelle et consentement accordé.
 */

const ACTIVE: GuardianLink = {
  school_id: "school-a",
  student_id: "student-1",
  guardian_user_id: "guardian-1",
  status: "active",
  consent_status: "granted",
  allowed_scopes: ["presence", "results_published"],
  validated_by: "director-1",
};
const ASK = { schoolId: "school-a", studentId: "student-1", scope: "presence" as const };

test("portal is disabled by default even with a perfect link", () => {
  assert.equal(guardianPortalEnabled({}), false);
  assert.equal(guardianPortalEnabled({ UNIVIA_GUARDIAN_PORTAL_ENABLED: "1" }), false);
  assert.equal(
    guardianPortalEnabled({ UNIVIA_GUARDIAN_PORTAL_ENABLED: "true" }),
    true
  );
  assert.equal(canGuardianSee(ACTIVE, ASK, false), false);
  assert.deepEqual(guardianVisibleStudents([ACTIVE], "school-a", false), []);
});

test("enabled portal still requires validation, consent, tenant and scope", () => {
  assert.equal(canGuardianSee(ACTIVE, ASK, true), true);
  assert.equal(
    canGuardianSee(ACTIVE, { ...ASK, scope: "deadlines" }, true),
    false
  );
  assert.equal(
    canGuardianSee(ACTIVE, { ...ASK, schoolId: "school-b" }, true),
    false
  );
  assert.equal(
    canGuardianSee(ACTIVE, { ...ASK, studentId: "student-2" }, true),
    false
  );
  for (const broken of [
    { ...ACTIVE, status: "pending" },
    { ...ACTIVE, status: "revoked" },
    { ...ACTIVE, consent_status: "not_recorded" },
    { ...ACTIVE, consent_status: "withdrawn" },
    { ...ACTIVE, validated_by: null },
  ]) {
    assert.equal(canGuardianSee(broken, ASK, true), false);
  }
  assert.equal(canGuardianSee(null, ASK, true), false);
});

test("several students of the same tenant, none from another", () => {
  const second = { ...ACTIVE, student_id: "student-2" };
  const otherTenant = {
    ...ACTIVE,
    school_id: "school-b",
    student_id: "student-3",
  };
  assert.deepEqual(
    guardianVisibleStudents([ACTIVE, second, otherTenant], "school-a", true),
    ["student-1", "student-2"]
  );
});

test("migration forbids self-attachment and membership creation", () => {
  const sql = readFileSync(
    "supabase/migrations/20261227000016_guardian_links.sql",
    "utf8"
  );
  assert.match(sql, /guardian_link_tenant_mismatch/);
  assert.match(sql, /consent_status = 'granted'/);
  assert.match(sql, /grant select on public\.guardian_links to authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)[^;]*to authenticated/);
  assert.doesNotMatch(sql, /insert into public\.school_memberships/);
});

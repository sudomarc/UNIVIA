import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  activeAssignedCourseIds,
  canManageAttendanceAgentAssignments,
  isAssignmentActive,
} from "../src/lib/attendance-agent.ts";
import {
  canAssignSchoolMemberRole,
  resolveSchoolMembership,
} from "../src/lib/school-membership-policy.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

const NOW = new Date("2026-12-18T08:00:00.000Z");
const base = { course_id: "course-1", valid_from: null, valid_until: null, revoked_at: null };

test("an agent without assignment has no course access", () => {
  assert.deepEqual(activeAssignedCourseIds([], NOW), []);
});

test("only active, in-period, non-revoked assignments grant courses", () => {
  const ids = activeAssignedCourseIds(
    [
      base,
      { ...base, course_id: "course-2", revoked_at: "2026-12-18T07:00:00.000Z" },
      { ...base, course_id: "course-3", valid_from: "2026-12-19T00:00:00.000Z" },
      { ...base, course_id: "course-4", valid_until: "2026-12-17T00:00:00.000Z" },
      {
        ...base,
        course_id: "course-5",
        valid_from: "2026-12-18T00:00:00.000Z",
        valid_until: "2026-12-18T23:59:59.000Z",
      },
      base,
    ],
    NOW,
  );
  assert.deepEqual(ids.sort(), ["course-1", "course-5"]);
});

test("invalid assignment dates fail closed", () => {
  assert.equal(isAssignmentActive({ ...base, valid_from: "not-a-date" }, NOW), false);
  assert.equal(isAssignmentActive({ ...base, valid_until: "not-a-date" }, NOW), false);
});

test("only director and admin manage assignments", () => {
  assert.equal(canManageAttendanceAgentAssignments("director"), true);
  assert.equal(canManageAttendanceAgentAssignments("admin"), true);
  for (const role of ["registrar", "teacher", "accountant", "admissions", "attendance_agent", "dev", null]) {
    assert.equal(canManageAttendanceAgentAssignments(role), false, String(role));
  }
});

test("attendance_agent is an assignable school role for director and admin only", () => {
  assert.equal(canAssignSchoolMemberRole("director", "attendance_agent"), true);
  assert.equal(canAssignSchoolMemberRole("admin", "attendance_agent"), true);
  assert.equal(canAssignSchoolMemberRole("registrar", "attendance_agent"), false);
  assert.equal(canAssignSchoolMemberRole("teacher", "attendance_agent"), false);
  assert.equal(canAssignSchoolMemberRole("attendance_agent", "attendance_agent"), false);
});

test("an active attendance_agent membership resolves instead of being denied", () => {
  const resolution = resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: { school_id: "school-1", role: "attendance_agent", status: "active" },
  });
  assert.equal(resolution.kind, "school_member");
  const suspended = resolveSchoolMembership({
    platformRole: null,
    platformRoleActive: false,
    membership: { school_id: "school-1", role: "attendance_agent", status: "suspended" },
  });
  assert.equal(suspended.kind, "denied");
});

test("agent navigation exposes no reports, finance or academic management", () => {
  const hrefs = getSchoolNavigation("ecole", "attendance_agent").map((item) => item.href);
  assert.equal(hrefs.some((href) => href.endsWith("/reports")), false);
  assert.equal(hrefs.some((href) => href.endsWith("/accounting")), false);
  assert.equal(hrefs.some((href) => href.endsWith("/classes")), false);
  assert.equal(hrefs.some((href) => href.endsWith("/team")), false);
});

test("migration adds the role, capability, tenant-scoped assignments and RLS", () => {
  const migration = readFileSync(
    join(process.cwd(), "supabase/migrations/20261226000001_attendance_agent_assignments.sql"),
    "utf8",
  );
  assert.match(migration, /'attendance_agent'/);
  assert.match(migration, /when 'attendance_agent' then p_capability in \(\s*'school_read', 'attendance_scan'/);
  assert.match(migration, /create table if not exists public\.attendance_agent_assignments/);
  assert.match(migration, /foreign key \(school_id, course_id\)\s*references public\.courses \(school_id, id\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /agent_user_id = \(select auth\.uid\(\)\)/);
  assert.equal(migration.toLowerCase().includes("drop table"), false);
});

test("scan routes enforce assignments server-side for attendance_agent", () => {
  const context = readFileSync(
    join(process.cwd(), "src/app/api/schools/[slug]/scan/context/route.ts"),
    "utf8",
  );
  const scan = readFileSync(
    join(process.cwd(), "src/app/api/schools/[slug]/scan/route.ts"),
    "utf8",
  );
  for (const source of [context, scan]) {
    assert.match(source, /attendance_agent_assignments/);
    assert.match(source, /activeAssignedCourseIds/);
    assert.match(source, /\.in\("id", assignedCourseIds\)/);
  }
  assert.match(scan, /affectation_pointage_requise/);
});

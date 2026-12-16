import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO1_SECTIONS_BY_ROLE,
  demo1AssignableRoles,
  demo1AssignedCourses,
  demo1CanAccessSection,
  demo1CanManageProfile,
  demo1CanPerform,
  demo1CanReadFinanceDetails,
  demo1CanReadFinanceSummary,
  demo1CanUpdateAttendance,
} from "../src/lib/demo1-permissions.ts";
import { DEMO1_INITIAL_COURSES } from "../src/lib/demo1-fixtures.ts";

test("each Demo 1 role receives only its documented sections", () => {
  assert.deepEqual(DEMO1_SECTIONS_BY_ROLE.director, ["overview", "students", "academic", "attendance", "cards", "team", "finance"]);
  assert.deepEqual(DEMO1_SECTIONS_BY_ROLE.admin, ["overview", "students", "academic", "attendance", "cards", "team", "finance"]);
  assert.deepEqual(DEMO1_SECTIONS_BY_ROLE.registrar, ["overview", "students", "academic", "attendance", "cards"]);
  assert.deepEqual(DEMO1_SECTIONS_BY_ROLE.accountant, ["finance"]);
  assert.deepEqual(DEMO1_SECTIONS_BY_ROLE.teacher, ["overview", "academic", "attendance"]);

  for (const [role, sections] of Object.entries(DEMO1_SECTIONS_BY_ROLE)) {
    for (const section of ["overview", "students", "academic", "attendance", "cards", "team", "finance"] as const) {
      assert.equal(demo1CanAccessSection(role as keyof typeof DEMO1_SECTIONS_BY_ROLE, section), sections.includes(section));
    }
  }
});

test("sensitive actions are limited to their school roles", () => {
  assert.equal(demo1CanPerform("director", "workspace_reset"), true);
  assert.equal(demo1CanPerform("admin", "workspace_reset"), false);
  assert.equal(demo1CanPerform("registrar", "workspace_reset"), false);
  assert.equal(demo1CanPerform("accountant", "workspace_reset"), false);
  assert.equal(demo1CanPerform("teacher", "workspace_reset"), false);

  for (const role of ["director", "admin", "registrar"] as const) {
    assert.equal(demo1CanPerform(role, "student_create"), true);
    assert.equal(demo1CanPerform(role, "academic_manage"), true);
    assert.equal(demo1CanPerform(role, "attendance_manage"), true);
    assert.equal(demo1CanPerform(role, "qr_print"), true);
  }
  for (const role of ["accountant", "teacher"] as const) {
    assert.equal(demo1CanPerform(role, "student_create"), false);
    assert.equal(demo1CanPerform(role, "student_archive"), false);
    assert.equal(demo1CanPerform(role, "academic_manage"), false);
    assert.equal(demo1CanPerform(role, "attendance_manage"), false);
    assert.equal(demo1CanPerform(role, "team_manage"), false);
    assert.equal(demo1CanPerform(role, "qr_print"), false);
  }
});

test("school-team assignment follows the existing membership policy hierarchy", () => {
  assert.deepEqual(demo1AssignableRoles("director"), ["admin", "accountant", "registrar", "teacher"]);
  assert.deepEqual(demo1AssignableRoles("admin"), ["accountant", "registrar", "teacher"]);
  assert.deepEqual(demo1AssignableRoles("registrar"), []);
  assert.deepEqual(demo1AssignableRoles("accountant"), []);
  assert.deepEqual(demo1AssignableRoles("teacher"), []);

  assert.equal(demo1CanManageProfile("director", "admin"), true);
  assert.equal(demo1CanManageProfile("director", "director"), false);
  assert.equal(demo1CanManageProfile("admin", "accountant"), true);
  assert.equal(demo1CanManageProfile("admin", "admin"), false);
  assert.equal(demo1CanManageProfile("admin", "director"), false);
  assert.equal(demo1CanManageProfile("registrar", "teacher"), false);
});

test("financial detail access is restricted to Accounting while leadership sees aggregates", () => {
  assert.equal(demo1CanReadFinanceSummary("director"), true);
  assert.equal(demo1CanReadFinanceSummary("admin"), true);
  assert.equal(demo1CanReadFinanceSummary("accountant"), true);
  assert.equal(demo1CanReadFinanceSummary("registrar"), false);
  assert.equal(demo1CanReadFinanceSummary("teacher"), false);

  assert.equal(demo1CanReadFinanceDetails("accountant"), true);
  for (const role of ["director", "admin", "registrar", "teacher"] as const) {
    assert.equal(demo1CanReadFinanceDetails(role), false);
  }
});

test("teacher course scope is assigned by exact normalized teacher name", () => {
  const courses = demo1AssignedCourses("  AMINATA BAH ", DEMO1_INITIAL_COURSES);
  assert.deepEqual(courses.map((course) => course.id), ["demo1-course-compta-1", "demo1-course-economie-1"]);
  assert.deepEqual(demo1AssignedCourses("", DEMO1_INITIAL_COURSES), []);
  assert.deepEqual(demo1AssignedCourses("Unknown Teacher", DEMO1_INITIAL_COURSES), []);
});

test("teachers can update attendance only for an assigned course", () => {
  assert.equal(demo1CanUpdateAttendance("teacher", { courseId: "demo1-course-economie-1" }, ["demo1-course-economie-1"]), true);
  assert.equal(demo1CanUpdateAttendance("teacher", { courseId: "demo1-course-compta-1" }, ["demo1-course-economie-1"]), false);
  assert.equal(demo1CanUpdateAttendance("teacher", { courseId: "" }, ["demo1-course-economie-1"]), false);
  assert.equal(demo1CanUpdateAttendance("accountant", { courseId: "demo1-course-economie-1" }), false);
  assert.equal(demo1CanUpdateAttendance("registrar", { courseId: "demo1-course-economie-1" }), true);
});

import test from "node:test";
import assert from "node:assert/strict";
import { getSchoolCapabilities, roleCanAccess } from "../src/lib/school-permissions.ts";

test("student financial detail is accountant-only", () => {
  assert.equal(roleCanAccess("accountant", "student_finance_read"), true);
  for (const role of ["director", "admin", "registrar", "teacher", "admissions"] as const) {
    assert.equal(roleCanAccess(role, "student_finance_read"), false, role);
  }
});

test("Admissions and Scolarité remain separate permission domains", () => {
  assert.equal(roleCanAccess("admissions", "admissions_read"), true);
  assert.equal(roleCanAccess("admissions", "academic_read"), false);
  assert.equal(roleCanAccess("registrar", "academic_read"), true);
  assert.equal(roleCanAccess("registrar", "admissions_read"), false);
});

test("getSchoolCapabilities reflects the production role matrix", () => {
  assert.ok(getSchoolCapabilities("accountant").includes("finance_write"));
  assert.ok(getSchoolCapabilities("admissions").includes("admissions_write"));
  assert.ok(!getSchoolCapabilities("teacher").includes("academic_write"));
});

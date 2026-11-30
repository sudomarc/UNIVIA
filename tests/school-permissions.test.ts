import test from "node:test";
import assert from "node:assert/strict";
import {
  isSchoolRole,
  resolveTenantRole,
  roleCanAccess,
  type SchoolRole,
} from "../src/lib/school-permissions.ts";

test("platform DEV is not a school role and has no tenant capabilities", () => {
  assert.equal(isSchoolRole("dev"), false);
  assert.equal(resolveTenantRole("dev", "principal", "principal"), null);
  assert.equal(roleCanAccess("dev" as SchoolRole, "finance_write"), false);
});

test("tenant role requires an active membership for the requested school", () => {
  assert.equal(resolveTenantRole("admin", null, "principal"), null);
  assert.equal(resolveTenantRole("admin", "another-school", "principal"), null);
  assert.equal(resolveTenantRole("director", "principal", "principal"), "director");
});

test("director and school admin currently share the coarse operational capabilities", () => {
  for (const role of ["director", "admin"] as const) {
    assert.equal(roleCanAccess(role, "school_read"), true);
    assert.equal(roleCanAccess(role, "academic_write"), true);
    assert.equal(roleCanAccess(role, "finance_read"), true);
    assert.equal(roleCanAccess(role, "finance_write"), true);
  }
});

test("accountant is limited to finance capabilities", () => {
  assert.equal(roleCanAccess("accountant", "finance_read"), true);
  assert.equal(roleCanAccess("accountant", "finance_write"), true);
  assert.equal(roleCanAccess("accountant", "academic_write"), false);
  assert.equal(roleCanAccess("accountant", "teacher_workspace"), false);
});

test("registrar manages academic records but not accounting capabilities", () => {
  assert.equal(roleCanAccess("registrar", "academic_write"), true);
  assert.equal(roleCanAccess("registrar", "finance_read"), false);
  assert.equal(roleCanAccess("registrar", "finance_write"), false);
});

test("teacher receives only teacher workspace capabilities", () => {
  assert.equal(roleCanAccess("teacher", "teacher_workspace"), true);
  assert.equal(roleCanAccess("teacher", "academic_write"), false);
  assert.equal(roleCanAccess("teacher", "finance_read"), false);
});

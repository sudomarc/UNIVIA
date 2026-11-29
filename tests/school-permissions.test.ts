import test from "node:test";
import assert from "node:assert/strict";
import { roleCanAccess } from "../src/lib/school-permissions.ts";

test("Super Admin has platform and tenant capabilities", () => {
  assert.equal(roleCanAccess("dev", "platform"), true);
  assert.equal(roleCanAccess("dev", "finance_write"), true);
});

test("director and school admin can manage academic and financial operations", () => {
  for (const role of ["director", "admin"] as const) {
    assert.equal(roleCanAccess(role, "academic_write"), true);
    assert.equal(roleCanAccess(role, "finance_write"), true);
  }
});

test("accountant is limited to finance capabilities", () => {
  assert.equal(roleCanAccess("accountant", "finance_read"), true);
  assert.equal(roleCanAccess("accountant", "finance_write"), true);
  assert.equal(roleCanAccess("accountant", "academic_write"), false);
  assert.equal(roleCanAccess("accountant", "teacher_workspace"), false);
});

test("registrar manages academic records but not accounting", () => {
  assert.equal(roleCanAccess("registrar", "academic_write"), true);
  assert.equal(roleCanAccess("registrar", "finance_read"), false);
  assert.equal(roleCanAccess("registrar", "finance_write"), false);
});

test("teacher receives only teacher workspace capabilities", () => {
  assert.equal(roleCanAccess("teacher", "teacher_workspace"), true);
  assert.equal(roleCanAccess("teacher", "academic_write"), false);
  assert.equal(roleCanAccess("teacher", "finance_read"), false);
});

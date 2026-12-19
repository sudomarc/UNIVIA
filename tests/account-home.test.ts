
import { test } from "node:test";
import assert from "node:assert/strict";
import { accountHomePath } from "../src/lib/redirect.ts";

test("DEV lands directly on the Super Admin console, even with a school slug", () => {
  assert.equal(accountHomePath("dev", null), "/platform/schools");
  assert.equal(accountHomePath("dev", "cao"), "/platform/schools");
});

test("the CAO director lands in the CAO tenant", () => {
  assert.equal(accountHomePath("director", "cao"), "/cao");
});

test("the Institut Horizon director lands in its tenant", () => {
  assert.equal(accountHomePath("director", "institut-horizon-conakry"), "/institut-horizon-conakry");
});

test("school staff land in their own school context", () => {
  assert.equal(accountHomePath("accountant", "institut-horizon-conakry"), "/institut-horizon-conakry");
  assert.equal(accountHomePath("teacher", "cao"), "/cao");
});

test("the admissions role lands directly in the admissions workspace", () => {
  assert.equal(accountHomePath("admissions", "cao"), "/cao/admissions");
});

test("legacy platform ADMIN keeps the legacy dashboard", () => {
  assert.equal(accountHomePath("admin", null), "/dashboard");
});

test("the student lands only in their own portal", () => {
  assert.equal(accountHomePath("student", "principal"), "/principal/student-portal");
  assert.equal(accountHomePath("student", null), "/login");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { accountHomePath } from "../src/lib/redirect.ts";

test("DEV lands directly on the Super Admin console", () => {
  assert.equal(accountHomePath("dev", null), "/platform/schools");
});

test("school staff land in their own school context", () => {
  assert.equal(accountHomePath("director", "principal"), "/principal");
  assert.equal(accountHomePath("accountant", "institut-horizon-conakry"), "/institut-horizon-conakry");
});

test("legacy platform ADMIN keeps the legacy dashboard", () => {
  assert.equal(accountHomePath("admin", null), "/dashboard");
});

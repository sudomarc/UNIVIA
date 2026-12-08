import test from "node:test";
import assert from "node:assert/strict";
import { PLANS_CATALOG } from "../src/lib/entitlements-catalog.ts";

const starter = PLANS_CATALOG.find((plan) => plan.code === "starter");
const professional = PLANS_CATALOG.find((plan) => plan.code === "professional");
const enterprise = PLANS_CATALOG.find((plan) => plan.code === "enterprise");

test("Starter remains a deliberately minimal single-school plan", () => {
  assert.ok(starter);
  assert.equal(starter.max_schools, 1);
  assert.equal(starter.max_users, 3);
  assert.equal(starter.max_students, 100);
  assert.equal(starter.max_storage_gb, 1);
  assert.deepEqual(starter.modules, ["core", "academic"]);
  assert.equal(starter.modules.includes("academic_advanced"), false);
  assert.equal(starter.modules.includes("finance"), false);
  assert.equal(starter.modules.includes("admin"), false);
  assert.equal(starter.modules.includes("communication"), false);
  assert.equal(starter.modules.includes("admissions"), false);
  assert.equal(starter.price_monthly_gnf, null);
  assert.equal(starter.price_yearly_gnf, null);
});

test("Professional adds finance and advanced administration without communication or admissions", () => {
  assert.ok(professional);
  assert.equal(professional.max_schools, 1);
  assert.equal(professional.max_users, 15);
  assert.equal(professional.max_students, 1000);
  assert.equal(professional.max_storage_gb, 5);
  assert.deepEqual(professional.modules, ["core", "academic", "academic_advanced", "finance", "admin"]);
  assert.equal(professional.modules.includes("communication"), false);
  assert.equal(professional.modules.includes("admissions"), false);
});

test("Enterprise provides the full planned module set for one establishment", () => {
  assert.ok(enterprise);
  assert.equal(enterprise.max_schools, 1);
  assert.equal(enterprise.max_users, 50);
  assert.equal(enterprise.max_students, 5000);
  assert.equal(enterprise.max_storage_gb, 25);
  assert.deepEqual(enterprise.modules, [
    "core",
    "academic",
    "academic_advanced",
    "finance",
    "admin",
    "communication",
    "admissions",
  ]);
});

test("All plans leave prices uncommitted until commercial approval", () => {
  for (const plan of PLANS_CATALOG) {
    assert.equal(plan.price_monthly_gnf, null);
    assert.equal(plan.price_yearly_gnf, null);
  }
});

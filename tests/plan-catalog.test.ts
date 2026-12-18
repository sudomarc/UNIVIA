import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyPlanChange,
  isPlanSellable,
  validatePlanMatrix,
  withDependencies,
} from "../src/lib/plan-catalog.ts";
import { PLANS_CATALOG } from "../src/lib/entitlements-catalog.ts";

/**
 * #208 — catalogue : dépendances fermées, prix configurables non
 * inventés, matrice à valider, rôles intacts lors d'un changement.
 */

test("dependencies close transitively and matrices are checked", () => {
  assert.deepEqual(withDependencies(["academic_advanced"]).sort(), [
    "academic",
    "academic_advanced",
    "core",
  ]);
  assert.deepEqual(validatePlanMatrix(["core", "academic"]), { ok: true });
  const broken = validatePlanMatrix(["academic_advanced"]);
  assert.equal(broken.ok, false);
  if (!broken.ok) {
    assert.ok(
      broken.missing.some(
        (entry) =>
          entry.module === "academic_advanced" &&
          entry.dependency === "academic"
      )
    );
  }
  for (const plan of PLANS_CATALOG) {
    assert.deepEqual(validatePlanMatrix(plan.modules), { ok: true }, plan.code);
  }
});

test("no plan is sellable while prices are undecided", () => {
  for (const plan of PLANS_CATALOG) {
    assert.equal(
      isPlanSellable({
        price_monthly: plan.price_monthly_gnf,
        price_yearly: plan.price_yearly_gnf,
        currency_code: null,
        tax_rate_bps: null,
        billing_cycles: [],
        matrix_validated_at: null,
      }),
      false,
      plan.code
    );
  }
  assert.equal(
    isPlanSellable({
      price_monthly: 1000,
      price_yearly: null,
      currency_code: "GNF",
      tax_rate_bps: 0,
      billing_cycles: ["monthly"],
      matrix_validated_at: "2026-12-18T00:00:00Z",
    }),
    true
  );
  assert.equal(
    isPlanSellable({
      price_monthly: 1000,
      price_yearly: null,
      currency_code: "GNF",
      tax_rate_bps: 0,
      billing_cycles: ["monthly"],
      matrix_validated_at: null,
    }),
    false
  );
});

test("plan change resolves entitlements without touching roles", () => {
  const members = [
    { user_id: "u1", role: "director" },
    { user_id: "u2", role: "accountant" },
  ];
  const result = applyPlanChange({
    planModules: ["finance", "academic_advanced"],
    members,
  });
  assert.deepEqual(result.entitlementModules.sort(), [
    "academic",
    "academic_advanced",
    "core",
    "finance",
  ]);
  assert.equal(result.members, members);
  assert.deepEqual(
    result.members.map((member) => member.role),
    ["director", "accountant"]
  );
});

test("migration keeps pricing configurable and history append-only", () => {
  const sql = readFileSync(
    "supabase/migrations/20261227000017_plan_catalog_versions.sql",
    "utf8"
  );
  assert.match(sql, /module_dependencies/);
  assert.match(sql, /plan_versions/);
  assert.match(sql, /currency_code/);
  assert.match(sql, /tax_rate_bps/);
  assert.match(sql, /matrix_validated_at/);
  assert.doesNotMatch(sql, /update public\.school_memberships/);
  assert.doesNotMatch(sql, /price_monthly_gnf\s*=\s*\d/);
});

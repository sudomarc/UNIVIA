import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildInstallmentPlan,
  installmentPlanBalance,
  parsePaymentMethodInput,
  parseProviderReference,
} from "../src/lib/payment-method.ts";

/**
 * #313 — moyens de paiement par établissement, référence prestataire,
 * échéanciers exacts. Aucun prestataire marchand intégré.
 */

test("payment method input is validated without hard-coded provider", () => {
  assert.deepEqual(
    parsePaymentMethodInput({ name: "Orange Money agence", type: "mobile_money" }),
    { ok: true, name: "Orange Money agence", type: "mobile_money", isActive: true }
  );
  assert.equal(parsePaymentMethodInput({ name: "X", type: "cash" }).ok, false);
  assert.equal(parsePaymentMethodInput({ name: "Especes", type: "bitcoin" }).ok, false);
});

test("provider reference is optional, short and non-sensitive", () => {
  assert.deepEqual(parseProviderReference(undefined), { ok: true, reference: null });
  assert.deepEqual(parseProviderReference(" OM-12345 "), {
    ok: true,
    reference: "OM-12345",
  });
  assert.equal(parseProviderReference("x").ok, false);
  assert.equal(parseProviderReference("a".repeat(121)).ok, false);
});

test("installment plan splits exactly, remainder on first entries", () => {
  const plan = buildInstallmentPlan({
    totalGnf: 100_001,
    count: 3,
    firstDueDate: "2026-10-15",
    intervalDays: 30,
  });
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.entries.map((e) => e.amount_gnf), [33_334, 33_334, 33_333]);
    assert.equal(
      plan.entries.reduce((sum, e) => sum + e.amount_gnf, 0),
      100_001
    );
    assert.deepEqual(
      plan.entries.map((e) => e.due_date),
      ["2026-10-15", "2026-11-14", "2026-12-14"]
    );
  }
  const single = buildInstallmentPlan({
    totalGnf: 50_000,
    count: 1,
    firstDueDate: "2026-10-15",
    intervalDays: 30,
  });
  assert.equal(single.ok && single.entries[0].amount_gnf, 50_000);
  assert.equal(
    buildInstallmentPlan({ totalGnf: 1, count: 25, firstDueDate: "2026-10-15", intervalDays: 30 }).ok,
    false
  );
});

test("partial application leaves the exact balance", () => {
  const balance = installmentPlanBalance(
    [{ amount_gnf: 40_000 }, { amount_gnf: 60_000 }],
    75_000
  );
  assert.deepEqual(balance, { total_gnf: 100_000, remaining_gnf: 25_000, settled: false });
});

test("migration keeps historical method unknown and scopes methods to the school", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000003_payment_methods_installments.sql",
    "utf8"
  );
  assert.match(migration, /add column if not exists payment_method_id/);
  assert.match(migration, /provider_reference text/);
  assert.match(migration, /proof_status text not null default 'declared'/);
  assert.match(migration, /payment_method_not_active_in_school/);
  assert.match(migration, /installments_student_plan_uidx/);
  assert.doesNotMatch(migration, /update public\.payments set payment_method_id/);
});

test("routes: methods configured by leadership, plans by accounting, payment carries method", () => {
  const methods = readFileSync(
    "src/app/api/schools/[slug]/accounting/payment-methods/route.ts",
    "utf8"
  );
  const plans = readFileSync(
    "src/app/api/schools/[slug]/accounting/installment-plans/route.ts",
    "utf8"
  );
  const payments = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/route.ts",
    "utf8"
  );
  assert.match(methods, /authorize\(request, context, \["director", "admin"\]\)/);
  assert.match(plans, /finance_write/);
  assert.match(plans, /buildInstallmentPlan/);
  assert.match(payments, /payment_method_id/);
  assert.match(payments, /provider_reference: providerReference\.reference/);
});

import {
  canManagePaymentMethods,
  canReadPaymentMethods,
  parsePaymentMethodActivation,
} from "../src/lib/payment-method.ts";

test("payment method toggle is director/admin only, accountant reads", () => {
  assert.equal(canManagePaymentMethods("director"), true);
  assert.equal(canManagePaymentMethods("admin"), true);
  assert.equal(canManagePaymentMethods("accountant"), false);
  assert.equal(canManagePaymentMethods("registrar"), false);
  assert.equal(canReadPaymentMethods("accountant"), true);
  assert.equal(canReadPaymentMethods("teacher"), false);
  assert.deepEqual(parsePaymentMethodActivation({ is_active: false }), {
    ok: true,
    isActive: false,
  });
  assert.equal(parsePaymentMethodActivation({}).ok, false);
  assert.equal(parsePaymentMethodActivation({ is_active: "non" }).ok, false);
});

test("toggle route preserves history and database guard refuses new payments", () => {
  const route = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/payment-methods/[id]/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  const guard = readFileSync(
    new URL(
      "../supabase/migrations/20261227000003_payment_methods_installments.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(route, /canManagePaymentMethods\(access\.role\)/);
  assert.match(route, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(route, /unchanged: true/);
  assert.doesNotMatch(route, /\.delete\(|from\("payments"\)/);
  // Garde base existante : nouveau paiement/changement de moyen refusé si
  // moyen désactivé ou autre tenant ; paiements existants intacts.
  assert.match(guard, /guard_payment_method_scope/);
  assert.match(guard, /payment_method_not_active_in_school/);
  assert.match(guard, /before insert or update of payment_method_id/);
});

test("toggle screen exposes deactivate/reactivate and explicit states", () => {
  const component = readFileSync(
    new URL("../src/components/schools/PaymentMethodAdmin.tsx", import.meta.url),
    "utf8"
  );
  const schoolLife = readFileSync(
    new URL("../src/app/[slug]/school-life/page.tsx", import.meta.url),
    "utf8"
  );
  const accounting = readFileSync(
    new URL("../src/app/[slug]/accounting/page.tsx", import.meta.url),
    "utf8"
  );
  assert.match(component, /Désactiver/);
  assert.match(component, /Réactiver/);
  assert.match(component, /historique est préservé/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /Accès refusé/);
  assert.match(component, /Aucun moyen de paiement configuré/);
  assert.match(schoolLife, /PaymentMethodAdmin/);
  assert.match(accounting, /PaymentMethodAdmin/);
});

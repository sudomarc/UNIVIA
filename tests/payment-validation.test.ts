import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canDecidePayment,
  countsAsCollected,
  isReceiptEligible,
  parsePaymentDecision,
  statusAfterDecision,
  sumCollectedPayments,
} from "../src/lib/payment-validation.ts";
import { buildReceiptPdf, receiptLines } from "../src/lib/payment-receipt.ts";
import { buildScolarite } from "../src/lib/scolarite.ts";
import { buildComptabilite } from "../src/lib/comptabilite.ts";

/**
 * #302 — validation comptable explicite des paiements étudiants.
 * Preuves locales : machine à états, exclusion des agrégats, reçu réservé
 * aux paiements validés, garde-fous statiques migration/routes.
 * Restent hors preuve locale : PostgreSQL/RLS éphémère et application
 * Production autorisée.
 */

test("pending and rejected never count as collected; validated and legacy do", () => {
  assert.equal(countsAsCollected("pending"), false);
  assert.equal(countsAsCollected("rejected"), false);
  assert.equal(countsAsCollected("validated"), true);
  assert.equal(countsAsCollected("legacy"), true);
  assert.equal(
    sumCollectedPayments([
      { montant_gnf: 100_000, validation_status: "validated" },
      { montant_gnf: 50_000, validation_status: "pending" },
      { montant_gnf: 25_000, validation_status: "rejected" },
      { montant_gnf: 10_000, validation_status: "legacy" },
    ]),
    110_000
  );
});

test("only pending/legacy can be decided; validated/rejected are terminal", () => {
  assert.equal(canDecidePayment("pending"), true);
  assert.equal(canDecidePayment("legacy"), true);
  assert.equal(canDecidePayment("validated"), false);
  assert.equal(canDecidePayment("rejected"), false);
  assert.equal(statusAfterDecision("validate"), "validated");
  assert.equal(statusAfterDecision("reject"), "rejected");
});

test("rejection requires a reason; validation forbids one", () => {
  assert.deepEqual(parsePaymentDecision({ action: "validate" }), {
    ok: true,
    action: "validate",
    reason: null,
  });
  assert.equal(parsePaymentDecision({ action: "validate", reason: "x" }).ok, false);
  assert.equal(parsePaymentDecision({ action: "reject" }).ok, false);
  assert.equal(parsePaymentDecision({ action: "reject", reason: "  " }).ok, false);
  assert.deepEqual(
    parsePaymentDecision({ action: "reject", reason: " Preuve illisible " }),
    { ok: true, action: "reject", reason: "Preuve illisible" }
  );
  assert.equal(parsePaymentDecision({ action: "delete" }).ok, false);
});

test("receipt is eligible only after explicit validation", () => {
  assert.equal(isReceiptEligible("validated"), true);
  for (const status of ["pending", "rejected", "legacy", null, undefined] as const) {
    assert.equal(isReceiptEligible(status), false);
  }
});

test("receipt PDF is a valid deterministic document carrying the reference", () => {
  const content = {
    reference: "REC-20261227-ABCD1234",
    schoolName: "Institut Exemple",
    amountGnf: 150_000,
    receivedOn: "2026-12-20",
    validatedAt: "2026-12-27T10:00:00.000Z",
    version: 1,
  };
  const pdf = buildReceiptPdf(content);
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("REC-20261227-ABCD1234"));
  assert.deepEqual(buildReceiptPdf(content), pdf);
  assert.ok(receiptLines(content).some((line) => line.includes("150")));
});

test("scolarite balances exclude pending/rejected payments", () => {
  const result = buildScolarite({
    classes: [{ id: "c1", nom: "L1" }],
    eleves: [{ id: "e1", nom: "Eleve Test", classe_id: "c1" }],
    frais: [
      {
        id: "f1",
        classe_id: "c1",
        libelle: "Scolarite",
        annee_scolaire: "2026-2027",
        montant_gnf: 200_000,
      },
    ],
    reglements: [
      { id: "p1", student_id: "e1", fee_id: "f1", montant_gnf: 80_000, recu_le: "2026-12-01", validation_status: "validated" },
      { id: "p2", student_id: "e1", fee_id: "f1", montant_gnf: 120_000, recu_le: "2026-12-02", validation_status: "pending" },
      { id: "p3", student_id: "e1", fee_id: "f1", montant_gnf: 40_000, recu_le: "2026-12-03", validation_status: "rejected" },
    ],
  });
  assert.equal(result.lignes[0].regle_gnf, 80_000);
  assert.equal(result.lignes[0].solde_gnf, 120_000);
  assert.equal(result.lignes[0].statut, "partiel");
});

test("comptabilite receipts and balance exclude pending/rejected payments", () => {
  const result = buildComptabilite({
    recettes: [
      { id: "p1", montant_gnf: 80_000, recu_le: "2026-12-01", validation_status: "validated" },
      { id: "p2", montant_gnf: 120_000, recu_le: "2026-12-02", validation_status: "pending" },
      { id: "p3", montant_gnf: 40_000, recu_le: "2026-12-03", validation_status: "rejected" },
    ],
    depenses: [],
  });
  assert.equal(result.totaux.recettes_gnf, 80_000);
  assert.equal(result.totaux.solde_gnf, 80_000);
  assert.equal(result.ecritures.length, 1);
});

test("migration guards transitions, receipts, idempotency and accountant-only RLS", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000000_payment_validation.sql",
    "utf8"
  );
  assert.match(migration, /validation_status text not null default 'pending'/);
  assert.match(migration, /set validation_status = 'legacy'/);
  assert.match(migration, /payments_idempotency_uidx/);
  assert.match(migration, /payment_validation_transition_forbidden/);
  assert.match(migration, /payment_rejection_reason_required/);
  assert.match(migration, /receipt_requires_validated_payment/);
  assert.match(migration, /create table if not exists public\.payment_receipts/);
  assert.match(migration, /content_hash text not null/);
  assert.match(
    migration,
    /create policy "accountant manage payments"[\s\S]*current_school_role\(\)\) = 'accountant'/
  );
  assert.doesNotMatch(migration, /is_platform_admin/);
});

test("both payment creation routes start pending; decision route is accountant-only and atomic", () => {
  const tenant = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/route.ts",
    "utf8"
  );
  const legacy = readFileSync("src/app/api/scolarite/reglement/route.ts", "utf8");
  const decision = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/[id]/validation/route.ts",
    "utf8"
  );
  const receipt = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/[id]/receipt/route.ts",
    "utf8"
  );
  assert.match(tenant, /validation_status: "pending"/);
  assert.match(tenant, /idempotency_key/);
  assert.match(legacy, /validation_status: "pending"/);
  assert.match(decision, /roleCanAccess\(access\.role, "finance_write"\)/);
  assert.match(decision, /\.in\("validation_status", \["pending", "legacy"\]\)/);
  assert.match(receipt, /isReceiptEligible/);
  assert.match(receipt, /payment_receipts/);
});

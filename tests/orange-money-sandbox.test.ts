import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signWebhook } from "../src/lib/partner-api.ts";
import {
  confirmOrangeMoneySandboxWebhook,
  createOrangeMoneySandboxStore,
  initiateOrangeMoneySandbox,
  reconcileOrangeMoneySandbox,
  type FeeDue,
  type OrangeMoneySandboxStore,
} from "../src/lib/orange-money-sandbox.ts";

/**
 * #587 — Orange Money sandbox et rapprochement automatique : initiation,
 * confirmation signée, reçu PDF, solde à jour, exceptions isolées et
 * idempotence du webhook. Données exclusivement synthétiques, aucun réseau.
 */

const SECRET = "sandbox-webhook-secret-fictif";
const NOW = "2026-12-24T10:00:00.000Z";
const NOW_SECONDS = Date.parse(NOW) / 1000;

function fee(overrides: Partial<FeeDue> = {}): FeeDue {
  return {
    school_id: "ecole-a",
    school_slug: "institut-exemple-a",
    school_name: "Institut Exemple A",
    student_id: "student-a",
    fee_id: "fee-a-2026",
    reference: "FAC-SYN-001",
    due_amount_gnf: 250_000,
    paid_amount_gnf: 0,
    due_date: "2026-12-31",
    ...overrides,
  };
}

function deps(currentFee: FeeDue = fee()) {
  return {
    lookupFee: (input: {
      school_id: string;
      school_slug: string;
      student_id: string;
      fee_id: string;
    }) =>
      currentFee.school_id === input.school_id &&
      currentFee.school_slug === input.school_slug &&
      currentFee.student_id === input.student_id &&
      currentFee.fee_id === input.fee_id
        ? currentFee
        : null,
  };
}

function signedWebhook(input: {
  id: string;
  transactionId: string;
  schoolId?: string;
  amountGnf?: number;
}) {
  const body = JSON.stringify({
    id: input.id,
    type: "orange_money.payment_confirmed",
    school_id: input.schoolId ?? "ecole-a",
    occurred_at: NOW,
    data: {
      transaction_id: input.transactionId,
      amount_gnf: String(input.amountGnf ?? 250_000),
    },
  });
  return {
    body,
    signatureHeader: signWebhook(SECRET, NOW_SECONDS, body),
  };
}

async function initiate(
  store: OrangeMoneySandboxStore,
  amountGnf = 250_000
) {
  let n = 0;
  const result = await initiateOrangeMoneySandbox(
    store,
    {
      mode: "sandbox",
      schoolId: "ecole-a",
      schoolSlug: "institut-exemple-a",
      studentId: "student-a",
      feeId: "fee-a-2026",
      amountGnf,
      newTransactionId: () => `om-sbx-tx-${++n}`,
      nowIso: NOW,
    },
    deps()
  );
  assert.equal(result.ok, true);
  return result.ok ? result.transaction : (null as never);
}

test("sandbox bout-en-bout : initiation, confirmation, reçu, solde, événement outbox", async () => {
  const source = readFileSync("src/lib/orange-money-sandbox.ts", "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.match(source, /paiement_reel_non_autorise/);

  const store = createOrangeMoneySandboxStore();
  const tx = await initiate(store);
  assert.equal(tx.status, "pending");
  assert.match(tx.provider_reference, /^OMSBX-/);

  const webhook = signedWebhook({ id: "om-evt-0001", transactionId: tx.transaction_id });
  const result = await confirmOrangeMoneySandboxWebhook(
    store,
    {
      mode: "sandbox",
      secret: SECRET,
      signatureHeader: webhook.signatureHeader,
      body: webhook.body,
      nowSeconds: NOW_SECONDS,
      nowIso: NOW,
    },
    deps()
  );
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.status, "matched");
  if (!result.ok || result.status !== "matched") throw new Error("attendu matched");
  assert.equal(result.balanceGnf, 0);
  assert.equal(result.transaction.status, "reconciled");
  assert.equal(result.receipt.amount_gnf, 250_000);
  assert.equal(result.receipt.sha256.length, 64);
  assert.ok(result.receipt.pdf_bytes > 100);
  assert.equal(result.receipt.lines.includes("Moyen de paiement : orange_money_sandbox"), true);
  assert.equal(result.notificationEvent.event_code, "payment.validated");
  assert.equal(result.notificationEvent.action_path, "/institut-exemple-a/accounting");
  assert.equal(store.receipts.length, 1);
  // Comptabilité voit l'encaissement sans ressaisie.
  assert.equal(store.transactions.filter((t) => t.status === "reconciled").length, 1);
});

test("webhook rejoué sans double crédit, ni signature valide avec event_id connu", async () => {
  const store = createOrangeMoneySandboxStore();
  const tx = await initiate(store);
  const webhook = signedWebhook({ id: "om-evt-0002", transactionId: tx.transaction_id });
  const input = {
    mode: "sandbox" as const,
    secret: SECRET,
    signatureHeader: webhook.signatureHeader,
    body: webhook.body,
    nowSeconds: NOW_SECONDS,
    nowIso: NOW,
  };
  const first = await confirmOrangeMoneySandboxWebhook(store, input, deps());
  assert.equal(first.ok && first.status, "matched");
  const replay = await confirmOrangeMoneySandboxWebhook(store, input, deps());
  assert.equal(replay.ok && replay.status, "exception");
  assert.equal(replay.ok && replay.status === "exception" && replay.code, "doublon_rejete");
  assert.equal(store.receipts.length, 1);

  // Même transaction avec un nouvel event_id : toujours pas de double crédit.
  const again = signedWebhook({ id: "om-evt-0003", transactionId: tx.transaction_id });
  const second = await confirmOrangeMoneySandboxWebhook(
    store,
    { ...input, signatureHeader: again.signatureHeader, body: again.body },
    deps()
  );
  assert.equal(second.ok && second.status, "exception");
  assert.equal(second.ok && second.status === "exception" && second.code, "doublon_rejete");
  assert.equal(store.receipts.length, 1);

  const forged = await confirmOrangeMoneySandboxWebhook(
    store,
    { ...input, signatureHeader: "t=1,v1=" + "0".repeat(64) },
    deps()
  );
  assert.deepEqual(forged, { ok: false, error: "signature_invalide_ou_expiree" });
});

test("exceptions isolées : montant partiel, montant supérieur, référence inconnue, hors tenant", async () => {
  const store = createOrangeMoneySandboxStore();
  const partial = await initiate(store, 100_000);
  const webhookPartial = signedWebhook({
    id: "om-evt-0010",
    transactionId: partial.transaction_id,
    amountGnf: 100_000,
  });
  const partialResult = await confirmOrangeMoneySandboxWebhook(
    store,
    {
      mode: "sandbox",
      secret: SECRET,
      signatureHeader: webhookPartial.signatureHeader,
      body: webhookPartial.body,
      nowSeconds: NOW_SECONDS,
      nowIso: NOW,
    },
    deps()
  );
  assert.equal(partialResult.ok && partialResult.status, "exception");
  assert.equal(
    partialResult.ok && partialResult.status === "exception" && partialResult.code,
    "montant_partiel"
  );
  assert.equal(partial.status, "exception");
  assert.equal(store.receipts.length, 0);

  // Montant supérieur au solde : isolé, aucun crédit arbitraire.
  const high = await reconcileOrangeMoneySandbox(
    store,
    {
      ...partial,
      transaction_id: "om-sbx-high",
      provider_reference: "OMSBX-high",
      amount_gnf: 300_000,
      status: "confirmed",
    },
    deps(),
    NOW
  );
  assert.equal(high.ok && high.status, "exception");
  assert.equal(
    high.ok && high.status === "exception" && high.code,
    "montant_superieur"
  );

  // Référence inconnue : isolation sans transaction locale.
  const unknown = signedWebhook({
    id: "om-evt-0011",
    transactionId: "om-sbx-inconnu",
  });
  const unknownResult = await confirmOrangeMoneySandboxWebhook(
    store,
    {
      mode: "sandbox",
      secret: SECRET,
      signatureHeader: unknown.signatureHeader,
      body: unknown.body,
      nowSeconds: NOW_SECONDS,
      nowIso: NOW,
    },
    deps()
  );
  assert.equal(unknownResult.ok && unknownResult.status, "exception");
  assert.equal(
    unknownResult.ok && unknownResult.status === "exception" && unknownResult.code,
    "reference_inconnue"
  );

  // Tentative de confirmation d'une transaction d'un autre établissement.
  const crossTenant = signedWebhook({
    id: "om-evt-0012",
    transactionId: partial.transaction_id,
    schoolId: "ecole-b",
  });
  const crossResult = await confirmOrangeMoneySandboxWebhook(
    store,
    {
      mode: "sandbox",
      secret: SECRET,
      signatureHeader: crossTenant.signatureHeader,
      body: crossTenant.body,
      nowSeconds: NOW_SECONDS,
      nowIso: NOW,
    },
    deps()
  );
  assert.equal(crossResult.ok && crossResult.status, "exception");
  assert.equal(
    crossResult.ok && crossResult.status === "exception" && crossResult.code,
    "destinataire_hors_tenant"
  );
  assert.equal(store.receipts.length, 0);
});

test("mode live refusé : aucun paiement réel sans autorisation explicite", async () => {
  const store = createOrangeMoneySandboxStore();
  let n = 0;
  const refused = await initiateOrangeMoneySandbox(
    store,
    {
      mode: "live",
      schoolId: "ecole-a",
      schoolSlug: "institut-exemple-a",
      studentId: "student-a",
      feeId: "fee-a-2026",
      amountGnf: 250_000,
      newTransactionId: () => `om-sbx-tx-${++n}`,
    },
    deps()
  );
  assert.deepEqual(refused, { ok: false, error: "paiement_reel_non_autorise" });
  const webhook = signedWebhook({ id: "om-evt-0020", transactionId: "om-sbx-1" });
  const refusedWebhook = await confirmOrangeMoneySandboxWebhook(
    store,
    {
      mode: "live",
      secret: SECRET,
      signatureHeader: webhook.signatureHeader,
      body: webhook.body,
      nowSeconds: NOW_SECONDS,
    },
    deps()
  );
  assert.deepEqual(refusedWebhook, { ok: false, error: "paiement_reel_non_autorise" });
  assert.equal(store.transactions.length, 0);
});

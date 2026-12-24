/**
 * Bloc F (#586/#587/#221) — branchement simulation/sandbox uniquement.
 * Fixtures 100 % synthétiques, aucun envoi réel, aucun argent réel.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  enqueueSimulatedMessageRow,
  processSimulatedMessageRows,
  type DueMessageRow,
  type MessageAttemptRecord,
  type MessageOutboxInsert,
} from "../src/lib/notification-message.ts";
import { createSimulatedProvider } from "../src/lib/notification-delivery.ts";
import {
  confirmSandboxWebhook,
  initiateSandboxTransaction,
  type ReconcileDeps,
  type SandboxTxRow,
} from "../src/lib/orange-money-reconcile.ts";
import type { FeeDue } from "../src/lib/orange-money-sandbox.ts";

const SCHOOL = "11111111-1111-4111-8111-111111111111";
const STUDENT = "22222222-2222-4222-8222-222222222222";
const FEE = "33333333-3333-4333-8333-333333333333";
const ACCOUNTANT = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-24T13:30:00.000Z";
const NOW_SECONDS = Math.floor(Date.parse(NOW) / 1000);
const SECRET = "secret-sandbox-synthetique-0123456789";

function messageStore() {
  const rows: MessageOutboxInsert[] = [];
  return {
    rows,
    insertOutbox: async (incoming: MessageOutboxInsert[]) => {
      let inserted = 0;
      for (const row of incoming) {
        const exists = rows.some(
          (r) =>
            r.school_id === row.school_id &&
            r.recipient_user_id === row.recipient_user_id &&
            r.event_code === row.event_code &&
            r.dedupe_key === row.dedupe_key &&
            r.channel === row.channel
        );
        if (!exists) {
          rows.push(row);
          inserted += 1;
        }
      }
      return { inserted };
    },
  };
}

const PAYMENT_EVENT = {
  event_code: "payment.validated",
  dedupe_key: "om:om-sbx-test-1:validated",
  payload: { reference: "REC-SBX-TEST-1", status: "validated" },
  action_path: "/institut-exemple-a/accounting",
};

test("notifications : destinataire autorisé tenant+rôle, déduplication, sans numéro", async () => {
  const store = messageStore();
  const deps = {
    lookupMemberRole: async (_school: string, user: string) =>
      user === ACCOUNTANT ? "accountant" : user === "director-1" ? "director" : null,
    isCandidateOfSchool: async (_school: string, user: string) =>
      user === "candidate-1",
    getMessagePreferences: async (user: string) =>
      user === "sans-numero"
        ? { phone: null, whatsapp_enabled: true, sms_enabled: true }
        : {
            phone: "+224600000000",
            whatsapp_enabled: true,
            sms_enabled: true,
            opted_out_events: ["schedule.changed"],
          },
    insertOutbox: store.insertOutbox,
  };
  const base = { schoolId: SCHOOL, schoolSlug: "institut-exemple-a" };

  const ok = await enqueueSimulatedMessageRow(deps, {
    ...base,
    recipientUserId: ACCOUNTANT,
    event: PAYMENT_EVENT,
  });
  assert.deepEqual(ok, { ok: true, inserted: 1, replayed: false, skipped: null });
  assert.equal(store.rows[0].channel, "whatsapp");
  assert.equal(store.rows[0].status, "queued");

  // Rejeu du même événement confirmé : aucun doublon.
  const replay = await enqueueSimulatedMessageRow(deps, {
    ...base,
    recipientUserId: ACCOUNTANT,
    event: PAYMENT_EVENT,
  });
  assert.equal(replay.ok && replay.replayed, true);
  assert.equal(store.rows.length, 1);

  // Finances individuelles : la direction n'est pas destinataire.
  const director = await enqueueSimulatedMessageRow(deps, {
    ...base,
    recipientUserId: "director-1",
    event: PAYMENT_EVENT,
  });
  assert.deepEqual(director, { ok: false, error: "destinataire_hors_tenant" });

  // Candidat de l'établissement : autorisé pour son événement.
  const candidate = await enqueueSimulatedMessageRow(deps, {
    ...base,
    recipientUserId: "candidate-1",
    event: {
      event_code: "candidate.decision_published",
      dedupe_key: "app:app-1:decision:accepted",
      payload: { reference: "CAND-2026-001", status: "accepted" },
      action_path: "/institut-exemple-a/admissions",
    },
  });
  assert.equal(candidate.ok && candidate.inserted, 1);

  // Sans numéro explicite : aucune ligne, l'in-app reste la trace.
  const noPhone = await enqueueSimulatedMessageRow(deps, {
    ...base,
    recipientUserId: ACCOUNTANT,
    event: { ...PAYMENT_EVENT, dedupe_key: "om:om-sbx-test-2:validated" },
  });
  assert.equal(noPhone.ok, true);
  const skipped = await enqueueSimulatedMessageRow(
    {
      ...deps,
      lookupMemberRole: async () => "accountant",
      getMessagePreferences: async () => ({
        phone: null,
        whatsapp_enabled: true,
        sms_enabled: true,
      }),
    },
    {
      ...base,
      recipientUserId: "sans-numero",
      event: { ...PAYMENT_EVENT, dedupe_key: "om:om-sbx-test-3:validated" },
    }
  );
  assert.equal(skipped.ok && skipped.skipped, "sans_numero");

  // Désabonnement d'un événement non obligatoire : supprimé journalisé.
  const optedOut = await enqueueSimulatedMessageRow(
    { ...deps, lookupMemberRole: async () => "teacher" },
    {
      ...base,
      recipientUserId: "teacher-1",
      event: {
        event_code: "schedule.changed",
        dedupe_key: "schedule:course-1:2026-12-28",
        payload: { reference: "course-1", starts_at: "2026-12-28" },
        action_path: "/institut-exemple-a/timetable",
      },
    }
  );
  assert.equal(optedOut.ok && optedOut.inserted, 1);
  const suppressed = store.rows.find((r) => r.event_code === "schedule.changed");
  assert.equal(suppressed?.status, "suppressed");
  assert.equal(suppressed?.suppression_reason, "desabonnement");
});

function dueRow(patch: Partial<DueMessageRow> = {}): DueMessageRow {
  return {
    id: "row-1",
    school_id: SCHOOL,
    recipient_user_id: ACCOUNTANT,
    event_code: "payment.validated",
    dedupe_key: "om:om-sbx-test-1:validated",
    channel: "whatsapp",
    attempts: 0,
    payload: { reference: "REC-SBX-TEST-1", status: "validated" },
    action_path: "/institut-exemple-a/accounting",
    ...patch,
  };
}

function workerHarness(rows: DueMessageRow[], failWith?: string) {
  const attempts: MessageAttemptRecord[] = [];
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const store = messageStore();
  const provider = createSimulatedProvider(
    failWith ? { failWith } : undefined
  );
  const deps = {
    listDue: async () => rows,
    getTenant: async () => ({
      school_slug: "institut-exemple-a",
      school_name: "Institut Exemple A",
    }),
    getMessagePreferences: async () => ({
      phone: "+224600000000",
      whatsapp_enabled: true,
      sms_enabled: true,
    }),
    recordAttempt: async (attempt: MessageAttemptRecord) => {
      attempts.push(attempt);
    },
    updateOutbox: async (id: string, patch: Record<string, unknown>) => {
      updates.push({ id, patch });
    },
    insertOutbox: store.insertOutbox,
    send: provider.send,
  };
  return { deps, attempts, updates, store, provider };
}

test("worker simulé : statut simulated, journal real_send=false, jamais sent", async () => {
  const h = workerHarness([dueRow()]);
  const summary = await processSimulatedMessageRows(h.deps, {
    schoolId: SCHOOL,
    now: new Date(NOW),
  });
  assert.deepEqual(summary, {
    processed: 1,
    simulated: 1,
    failed: 0,
    dead: 0,
    suppressed: 0,
    fallback_enqueued: 0,
  });
  assert.equal(h.updates[0].patch.status, "simulated");
  assert.equal(h.attempts[0].provider, "simulated");
  assert.equal(h.attempts[0].real_send, false);
  assert.equal(h.attempts[0].outcome, "simulated");
  assert.match(h.provider.journal[0].provider_message_id ?? "", /^sim:/);
});

test("worker simulé : backoff, épuisement, repli SMS unique, ligne altérée supprimée", async () => {
  // Erreur réessayable : failed + next_attempt_at = +60 s (tentative 1).
  const retry = workerHarness([dueRow()], "fournisseur_indisponible");
  const retrySummary = await processSimulatedMessageRows(retry.deps, {
    schoolId: SCHOOL,
    now: new Date(NOW),
  });
  assert.equal(retrySummary.failed, 1);
  assert.equal(retry.updates[0].patch.status, "failed");
  assert.equal(
    retry.updates[0].patch.next_attempt_at,
    new Date(Date.parse(NOW) + 60_000).toISOString()
  );

  // Tentative 5 en échec : dead + repli SMS en file une seule fois.
  const dead = workerHarness([dueRow({ attempts: 4 })], "fournisseur_indisponible");
  const deadSummary = await processSimulatedMessageRows(dead.deps, {
    schoolId: SCHOOL,
    now: new Date(NOW),
  });
  assert.equal(deadSummary.dead, 1);
  assert.equal(deadSummary.fallback_enqueued, 1);
  assert.equal(dead.store.rows[0].channel, "sms");
  assert.equal(dead.store.rows[0].status, "queued");

  // Payload altéré (clé hors catalogue) : supprimé, aucun envoi simulé.
  const tampered = workerHarness([
    dueRow({ payload: { reference: "X", status: "validated", montant: "999" } }),
  ]);
  const tamperedSummary = await processSimulatedMessageRows(tampered.deps, {
    schoolId: SCHOOL,
    now: new Date(NOW),
  });
  assert.equal(tamperedSummary.suppressed, 1);
  assert.equal(tampered.provider.journal.length, 0);
  assert.equal(tampered.attempts[0].error_code, "message_hors_tenant");

  // Ligne d'un autre tenant : supprimée.
  const cross = workerHarness([
    dueRow({ school_id: "99999999-9999-4999-8999-999999999999" }),
  ]);
  const crossSummary = await processSimulatedMessageRows(cross.deps, {
    schoolId: SCHOOL,
    now: new Date(NOW),
  });
  assert.equal(crossSummary.suppressed, 1);
  assert.equal(cross.provider.journal.length, 0);
});

// --- Orange Money sandbox branché comptabilité ---

function feeDue(patch: Partial<FeeDue> = {}): FeeDue {
  return {
    school_id: SCHOOL,
    school_slug: "institut-exemple-a",
    school_name: "Institut Exemple A",
    student_id: STUDENT,
    fee_id: FEE,
    reference: "FEE-33333333",
    due_amount_gnf: 250_000,
    paid_amount_gnf: 0,
    due_date: "2026-12-31",
    ...patch,
  };
}

function reconcileHarness(fee: FeeDue | null = feeDue()) {
  const transactions: SandboxTxRow[] = [];
  const claimed = new Set<string>();
  const recorded: string[] = [];
  const notified: string[] = [];
  let seq = 0;
  const deps: ReconcileDeps = {
    lookupFeeDue: async () => fee,
    hasInFlightTransaction: async ({ student_id, fee_id }) =>
      transactions.some(
        (t) =>
          t.student_id === student_id &&
          t.fee_id === fee_id &&
          (t.status === "pending" || t.status === "confirmed")
      ),
    insertTransaction: async (tx) => {
      const row = { ...tx, id: `tx-row-${++seq}` };
      transactions.push(row);
      return row;
    },
    getTransaction: async (schoolId, transactionId) =>
      transactions.find(
        (t) => t.school_id === schoolId && t.transaction_id === transactionId
      ) ?? null,
    updateTransaction: async (id, patch) => {
      const row = transactions.find((t) => t.id === id);
      if (row) Object.assign(row, patch);
    },
    claimWebhookEvent: async ({ event_id }) => {
      if (claimed.has(event_id)) return false;
      claimed.add(event_id);
      return true;
    },
    recordValidatedPayment: async ({ tx, receipt }) => {
      recorded.push(tx.provider_reference);
      return {
        payment_id: `payment-${recorded.length}`,
        receipt_reference: receipt.reference,
      };
    },
    notifyPaymentValidated: async ({ event }) => {
      notified.push(event.dedupe_key);
    },
  };
  return { deps, transactions, claimed, recorded, notified };
}

async function initiate(
  h: ReturnType<typeof reconcileHarness>,
  amountGnf = 250_000,
  id = "om-sbx-test-1"
) {
  const result = await initiateSandboxTransaction(h.deps, {
    mode: "sandbox",
    schoolId: SCHOOL,
    schoolSlug: "institut-exemple-a",
    studentId: STUDENT,
    feeId: FEE,
    amountGnf,
    initiatedBy: ACCOUNTANT,
    newTransactionId: () => id,
  });
  if (!result.ok) throw new Error(result.error);
  return result.transaction;
}

function signedWebhook(input: {
  id: string;
  transactionId: string;
  amountGnf?: number;
  schoolId?: string;
}) {
  const body = JSON.stringify({
    id: input.id,
    school_id: input.schoolId ?? SCHOOL,
    data: {
      transaction_id: input.transactionId,
      amount_gnf: input.amountGnf ?? 250_000,
    },
  });
  const signature = createHmac("sha256", SECRET)
    .update(`${NOW_SECONDS}.${body}`, "utf8")
    .digest("hex");
  return { body, signatureHeader: `t=${NOW_SECONDS},v1=${signature}` };
}

function webhookInput(w: { body: string; signatureHeader: string }) {
  return {
    mode: "sandbox" as const,
    secret: SECRET,
    signatureHeader: w.signatureHeader,
    body: w.body,
    nowSeconds: NOW_SECONDS,
    nowIso: NOW,
  };
}

test("orange money sandbox : initiation, webhook HMAC, rapprochement, reçu, solde, notification", async () => {
  const h = reconcileHarness();
  const tx = await initiate(h);
  assert.equal(tx.status, "pending");
  assert.equal(tx.provider_reference, "OMSBX-test-1");

  // Doublon en cours pour le même étudiant/frais : rejeté.
  const duplicate = await initiateSandboxTransaction(h.deps, {
    mode: "sandbox",
    schoolId: SCHOOL,
    schoolSlug: "institut-exemple-a",
    studentId: STUDENT,
    feeId: FEE,
    amountGnf: 250_000,
    initiatedBy: ACCOUNTANT,
    newTransactionId: () => "om-sbx-test-2",
  });
  assert.deepEqual(duplicate, { ok: false, error: "doublon_rejete" });

  const result = await confirmSandboxWebhook(
    h.deps,
    webhookInput(signedWebhook({ id: "om-evt-blocf-1", transactionId: tx.transaction_id }))
  );
  assert.equal(result.ok && result.status, "matched");
  if (!result.ok || result.status !== "matched") throw new Error("attendu matched");
  assert.equal(result.balance_gnf, 0);
  assert.equal(result.receipt.reference, "REC-SBX-TEST-1");
  assert.equal(result.receipt.sha256.length, 64);
  assert.ok(result.receipt.pdf_bytes > 100);
  assert.deepEqual(h.recorded, ["OMSBX-test-1"]);
  assert.deepEqual(h.notified, ["om:om-sbx-test-1:validated"]);
  assert.equal(h.transactions[0].status, "reconciled");
  assert.equal(h.transactions[0].payment_id, "payment-1");

  // Rejeu du même webhook : anti-rejeu, aucun double crédit.
  const replay = await confirmSandboxWebhook(
    h.deps,
    webhookInput(signedWebhook({ id: "om-evt-blocf-1", transactionId: tx.transaction_id }))
  );
  assert.equal(replay.ok && replay.status === "exception" && replay.code, "doublon_rejete");
  assert.equal(h.recorded.length, 1);

  // Nouvel event_id, même transaction rapprochée : toujours doublon.
  const again = await confirmSandboxWebhook(
    h.deps,
    webhookInput(signedWebhook({ id: "om-evt-blocf-2", transactionId: tx.transaction_id }))
  );
  assert.equal(again.ok && again.status === "exception" && again.code, "doublon_rejete");
  assert.equal(h.recorded.length, 1);
});

test("orange money sandbox : partiel/supérieur/inconnu/hors tenant isolés, signature et live refusés", async () => {
  // Partiel : exception comptabilité, aucun crédit, solde restant exposé.
  const partialH = reconcileHarness();
  const partial = await initiate(partialH, 100_000, "om-sbx-partiel");
  const partialResult = await confirmSandboxWebhook(
    partialH.deps,
    webhookInput(
      signedWebhook({
        id: "om-evt-blocf-10",
        transactionId: partial.transaction_id,
        amountGnf: 100_000,
      })
    )
  );
  assert.equal(
    partialResult.ok && partialResult.status === "exception" && partialResult.code,
    "montant_partiel"
  );
  assert.equal(
    partialResult.ok && partialResult.status === "exception" && partialResult.remaining_gnf,
    250_000
  );
  assert.equal(partialH.recorded.length, 0);
  assert.equal(partialH.transactions[0].status, "exception");

  // Supérieur au solde : isolé.
  const highH = reconcileHarness(feeDue({ paid_amount_gnf: 200_000 }));
  const high = await initiate(highH, 100_000, "om-sbx-superieur");
  const highResult = await confirmSandboxWebhook(
    highH.deps,
    webhookInput(
      signedWebhook({
        id: "om-evt-blocf-11",
        transactionId: high.transaction_id,
        amountGnf: 100_000,
      })
    )
  );
  assert.equal(
    highResult.ok && highResult.status === "exception" && highResult.code,
    "montant_superieur"
  );
  assert.equal(highH.recorded.length, 0);

  // Référence inconnue : event_id non consommé (rejeu possible).
  const unknownH = reconcileHarness();
  const unknown = await confirmSandboxWebhook(
    unknownH.deps,
    webhookInput(signedWebhook({ id: "om-evt-blocf-12", transactionId: "om-sbx-inconnu" }))
  );
  assert.equal(
    unknown.ok && unknown.status === "exception" && unknown.code,
    "reference_inconnue"
  );
  assert.equal(unknownH.claimed.size, 0);

  // Webhook d'un autre tenant : référence inconnue, rien divulgué.
  const crossH = reconcileHarness();
  const crossTx = await initiate(crossH, 250_000, "om-sbx-cross");
  const cross = await confirmSandboxWebhook(
    crossH.deps,
    webhookInput(
      signedWebhook({
        id: "om-evt-blocf-13",
        transactionId: crossTx.transaction_id,
        schoolId: "99999999-9999-4999-8999-999999999999",
      })
    )
  );
  assert.equal(cross.ok && cross.status === "exception" && cross.code, "reference_inconnue");
  assert.equal(crossH.recorded.length, 0);

  // Signature invalide et mode live : refusés fail closed.
  const forged = await confirmSandboxWebhook(crossH.deps, {
    ...webhookInput(
      signedWebhook({ id: "om-evt-blocf-14", transactionId: crossTx.transaction_id })
    ),
    signatureHeader: `t=${NOW_SECONDS},v1=${"0".repeat(64)}`,
  });
  assert.deepEqual(forged, { ok: false, error: "signature_invalide_ou_expiree" });

  const liveInit = await initiateSandboxTransaction(crossH.deps, {
    mode: "live",
    schoolId: SCHOOL,
    schoolSlug: "institut-exemple-a",
    studentId: STUDENT,
    feeId: FEE,
    amountGnf: 250_000,
    initiatedBy: ACCOUNTANT,
    newTransactionId: () => "om-sbx-live",
  });
  assert.deepEqual(liveInit, { ok: false, error: "paiement_reel_non_autorise" });
  const liveWebhook = await confirmSandboxWebhook(crossH.deps, {
    ...webhookInput(
      signedWebhook({ id: "om-evt-blocf-15", transactionId: crossTx.transaction_id })
    ),
    mode: "live",
  });
  assert.deepEqual(liveWebhook, { ok: false, error: "paiement_reel_non_autorise" });
});

test("bloc F : migration fail-closed et routes comptabilité seule, jamais réel", () => {
  const sql = readFileSync(
    "supabase/migrations/20270102000000_bloc_f_notifications_paiements_sandbox.sql",
    "utf8"
  );
  assert.match(sql, /channel in \('in_app', 'email', 'whatsapp', 'sms'\)/);
  assert.match(sql, /'simulated'/);
  assert.match(sql, /check \(real_send = false\)/);
  assert.match(sql, /check \(mode = 'sandbox'\)/);
  assert.match(sql, /unique \(school_id, transaction_id\)/);
  assert.match(sql, /unique \(school_id, provider_reference\)/);
  assert.match(sql, /payments_sandbox_provider_reference_uidx/);
  assert.match(sql, /orange_money_webhook_events/);
  assert.match(sql, /revoke all on public\.orange_money_sandbox_transactions/);
  assert.doesNotMatch(sql, /mode = 'live'|real_send = true/);

  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/orange-money-sandbox/route.ts",
    "utf8"
  );
  assert.match(route, /finance_write/);
  assert.match(route, /real_money: false/);

  const webhook = readFileSync(
    "src/app/api/webhooks/orange-money-sandbox/route.ts",
    "utf8"
  );
  assert.match(webhook, /x-univia-signature/);
  assert.match(webhook, /real_money: false/);

  const server = readFileSync("src/lib/orange-money-server.ts", "utf8");
  assert.match(server, /ORANGE_MONEY_SANDBOX_ENABLED/);
  assert.match(server, /paiement_reel_non_autorise/);
  assert.match(server, /aucun argent réel/);
  assert.doesNotMatch(server, /\bfetch\s*\(/);

  const outbox = readFileSync("src/lib/notification-outbox-server.ts", "utf8");
  assert.match(outbox, /createSimulatedProvider/);
  assert.match(outbox, /real_send: false/);
});

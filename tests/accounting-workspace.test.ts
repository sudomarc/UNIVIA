import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCOUNTING_OUT_OF_SCOPE,
  PAYMENT_QUEUE_LABELS,
  accountingActionsForRole,
  buildAccountingQueues,
  canAccessAccountingWorkspace,
  groupPaymentsByQueue,
  paymentValidationErrorLabel,
  type PaymentQueueItem,
} from "../src/lib/accounting-workspace.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

/**
 * #202 — espace Comptabilité distinct de la Direction : files de
 * validation, séparation des tâches, hors-périmètre signalé, rapports
 * alignés sur la validation #302.
 */

test("queues expose pending, legacy review and rejected payments", () => {
  const queues = buildAccountingQueues({
    payments_pending: 4,
    payments_rejected: 1,
    payments_legacy: 9,
  });
  assert.deepEqual(
    queues.map((queue) => [queue.key, queue.count, queue.action]),
    [
      ["paiements_en_attente", 4, "validation"],
      ["paiements_historiques", 9, "revue"],
      ["paiements_rejetes", 1, "suivi"],
    ]
  );
  const unavailable = buildAccountingQueues({
    payments_pending: null,
    payments_rejected: null,
    payments_legacy: null,
  });
  assert.ok(unavailable.every((queue) => queue.count === null));
});

test("only the accountant works in this workspace, direction included out", () => {
  assert.deepEqual(accountingActionsForRole("accountant"), [
    "saisie",
    "validation",
    "revue",
    "export",
  ]);
  for (const role of ["director", "admin", "registrar", "teacher", "admissions", "attendance_agent"]) {
    assert.equal(canAccessAccountingWorkspace(role), false, role);
  }
});

test("out-of-scope features are named, not simulated", () => {
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("prestataire")));
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("abonnement UNIVIA")));
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("Sanctions automatiques")));
});

test("accounting page is tenant-scoped and excludes pending/rejected from totals", () => {
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");
  assert.match(page, /resolveSchoolAccess/);
  assert.match(page, /canAccessAccountingWorkspace/);
  assert.match(page, /countsAsCollected\(payment\.validation_status\)/);
  assert.match(page, /eq\("school_id", access\.school\.id\)/);
  assert.match(page, /ACCOUNTING_OUT_OF_SCOPE/);
});

test("navigation shows accounting to the accountant only", () => {
  const accountant = getSchoolNavigation("ucao", "accountant", false);
  assert.ok(accountant.some((item) => item.href === "/ucao/accounting"));
  for (const role of ["director", "registrar", "teacher"] as const) {
    assert.ok(
      !getSchoolNavigation("ucao", role, false).some((item) => item.label === "Comptabilité"),
      role
    );
  }
});

/**
 * #302/#202 — écran de traitement de la validation comptable : files
 * pending/legacy/rejected, décision via l'API existante, motif de rejet
 * obligatoire, états vide/erreur/permission, repli non déployé.
 */

const queueItem = (
  id: string,
  status: PaymentQueueItem["status"],
  receivedOn: string
): PaymentQueueItem => ({
  id,
  studentName: "Étudiant fictif",
  feeLabel: "Frais fictifs · 2026-2027",
  amountGnf: 1000,
  receivedOn,
  status,
  rejectionReason: status === "rejected" ? "motif fictif" : null,
});

test("validation queues group by status, newest first, without mutating input", () => {
  const items = [
    queueItem("a", "pending", "2026-12-01"),
    queueItem("b", "pending", "2026-12-10"),
    queueItem("c", "legacy", "2026-11-01"),
    queueItem("d", "rejected", "2026-12-05"),
  ];
  const queues = groupPaymentsByQueue(items);
  assert.deepEqual(queues.pending.map((item) => item.id), ["b", "a"]);
  assert.deepEqual(queues.legacy.map((item) => item.id), ["c"]);
  assert.deepEqual(queues.rejected.map((item) => item.id), ["d"]);
  assert.deepEqual(items.map((item) => item.id), ["a", "b", "c", "d"]);
  assert.equal(PAYMENT_QUEUE_LABELS.pending.decidable, true);
  assert.equal(PAYMENT_QUEUE_LABELS.legacy.decidable, true);
  assert.equal(PAYMENT_QUEUE_LABELS.rejected.decidable, false);
});

test("validation error codes get honest French labels", () => {
  assert.match(paymentValidationErrorLabel("permission_finance_requise"), /comptabilité/);
  assert.match(paymentValidationErrorLabel("paiement_deja_decide"), /déjà été décidé/);
  assert.match(paymentValidationErrorLabel("motif_rejet_requis"), /motif/);
  assert.match(paymentValidationErrorLabel("code_inconnu"), /erreur/);
});

test("validation screen decides through the existing API with a mandatory rejection reason", () => {
  const component = readFileSync(
    "src/components/schools/PaymentValidationQueue.tsx",
    "utf8"
  );
  assert.match(component, /\/accounting\/payments\/\$\{encodeURIComponent\(item\.id\)\}\/validation/);
  assert.match(component, /method: "PATCH"/);
  assert.match(component, /parsePaymentDecision/);
  assert.match(component, /Motif obligatoire pour rejeter/);
  assert.match(component, /permissionDenied/);
  assert.match(component, /PAYMENT_QUEUE_LABELS\[activeQueue\]\.empty/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /credit_created_gnf/);
});

test("accounting page loads tenant-scoped validation queues with a clean fallback", () => {
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");
  assert.match(page, /PaymentValidationQueue/);
  assert.match(page, /in\("validation_status", \["pending", "legacy", "rejected"\]\)/);
  assert.match(page, /validationAvailable = !queueResult\.error/);
  assert.match(page, /available=\{validationAvailable\}/);
});

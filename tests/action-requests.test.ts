import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACTION_REQUEST_CATALOG,
  actionDecisionEvent,
  canTransition,
  checkActionDecision,
  checkActionRequestInput,
  inboxForRole,
  myRequests,
} from "../src/lib/action-requests.ts";

/**
 * #533 — moteur demandes/approbations : routage par rôle, machine à
 * états, refus motivé, boîte d'actions, dormants fermés par défaut.
 */

const base = {
  title: "Attestation de scolarité",
  details: "Pour un dossier de stage fictif.",
  idempotency_key: "req-test-0001",
};

test("routage école : chaque type part vers le bon rôle traitant", () => {
  const leave = checkActionRequestInput({ ...base, type: "leave_request" }, "teacher");
  assert.equal(leave.ok && leave.handler, "director");
  const discount = checkActionRequestInput(
    { ...base, type: "fee_discount", amount_gnf: 500000 },
    "accountant"
  );
  assert.equal(discount.ok && discount.handler, "director");
  // Types historiques étudiant : handler conservé pour l'historique,
  // mais aucun demandeur web (lecture seule, 2026-12-23).
  assert.equal(ACTION_REQUEST_CATALOG.attestation.handler, "registrar");
  assert.deepEqual(ACTION_REQUEST_CATALOG.attestation.requesters, []);
  assert.deepEqual(ACTION_REQUEST_CATALOG.payment_declaration.requesters, []);
});

test("un rôle ne crée pas une demande réservée à un autre", () => {
  const result = checkActionRequestInput({ ...base, type: "attestation" }, "teacher");
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.status, 403);
});

test("montant requis pour les demandes chiffrées, borné et arrondi", () => {
  assert.equal(
    checkActionRequestInput({ ...base, type: "fee_discount" }, "accountant").ok,
    false
  );
  const ok = checkActionRequestInput(
    { ...base, type: "fee_discount", amount_gnf: 500000.4 },
    "accountant"
  );
  assert.equal(ok.ok && ok.input.amountGnf, 500000);
  assert.equal(
    checkActionRequestInput({ ...base, type: "fee_discount", amount_gnf: -5 }, "accountant").ok,
    false
  );
});

test("parent lecture seule : refusé même avec activation dormante", () => {
  const refused = checkActionRequestInput({ ...base, type: "outing_authorization" }, "guardian");
  assert.equal(refused.ok, false);
  const stillRefused = checkActionRequestInput(
    { ...base, type: "outing_authorization" },
    "guardian",
    { dormantEnabled: true }
  );
  assert.equal(stillRefused.ok, false);
  assert.equal(!stillRefused.ok && stillRefused.error, "lecture_seule_etudiant_parent");
  for (const [type, rule] of Object.entries(ACTION_REQUEST_CATALOG)) {
    if (type.startsWith("guardian_") || type === "outing_authorization") {
      assert.equal(rule.dormant, true, type);
    }
  }
});

test("machine à états : pas de saut ni de retour depuis un état final", () => {
  assert.equal(canTransition("pending", "approved"), true);
  assert.equal(canTransition("pending", "completed"), false);
  assert.equal(canTransition("approved", "completed"), true);
  assert.equal(canTransition("rejected", "approved"), false);
  assert.equal(canTransition("completed", "pending"), false);
});

const pending = { status: "pending" as const, handler_role: "registrar", requester_user_id: "student-1" };

test("décision réservée au rôle traitant, admin peut suppléer", () => {
  const wrong = checkActionDecision({
    request: pending, actorUserId: "acc-1", actorRole: "accountant", decision: "approved", reason: null,
  });
  assert.equal(wrong.ok, false);
  const handler = checkActionDecision({
    request: pending, actorUserId: "reg-1", actorRole: "registrar", decision: "approved", reason: null,
  });
  assert.equal(handler.ok, true);
  const admin = checkActionDecision({
    request: pending, actorUserId: "adm-1", actorRole: "admin", decision: "in_review", reason: null,
  });
  assert.equal(admin.ok, true);
});

test("refus sans motif interdit, annulation réservée au demandeur", () => {
  const noReason = checkActionDecision({
    request: pending, actorUserId: "reg-1", actorRole: "registrar", decision: "rejected", reason: " ",
  });
  assert.equal(noReason.ok, false);
  const withReason = checkActionDecision({
    request: pending, actorUserId: "reg-1", actorRole: "registrar", decision: "rejected", reason: "Pièce illisible",
  });
  assert.equal(withReason.ok, true);
  const otherCancel = checkActionDecision({
    request: pending, actorUserId: "reg-1", actorRole: "registrar", decision: "cancelled", reason: null,
  });
  assert.equal(otherCancel.ok, false);
  // Lecture seule : même le demandeur étudiant n'annule plus rien.
  const ownCancel = checkActionDecision({
    request: pending, actorUserId: "student-1", actorRole: "student", decision: "cancelled", reason: null,
  });
  assert.equal(ownCancel.ok, false);
  assert.equal(!ownCancel.ok && ownCancel.error, "lecture_seule_etudiant_parent");
  const candidateCancel = checkActionDecision({
    request: { ...pending, requester_user_id: "cand-1" },
    actorUserId: "cand-1", actorRole: "candidate", decision: "cancelled", reason: null,
  });
  assert.equal(candidateCancel.ok, true);
});

test("boîte d'actions : file du rôle, en attente/en cours seulement", () => {
  const rows = [
    { id: "1", handler_role: "registrar", status: "pending" as const, requester_user_id: "a" },
    { id: "2", handler_role: "registrar", status: "approved" as const, requester_user_id: "a" },
    { id: "3", handler_role: "accountant", status: "in_review" as const, requester_user_id: "b" },
  ];
  assert.deepEqual(inboxForRole(rows, "registrar").map((r) => r.id), ["1"]);
  assert.deepEqual(inboxForRole(rows, "admin").map((r) => r.id), ["1", "3"]);
  assert.deepEqual(myRequests(rows, "a").map((r) => r.id), ["1", "2"]);
});

test("événement de décision idempotent pour l'outbox", () => {
  const event = actionDecisionEvent({
    requestId: "req-1", type: "attestation", status: "approved", schoolSlug: "demo-1",
  });
  assert.equal(event.event_code, "action_request.decided");
  assert.equal(event.dedupe_key, "action:req-1:approved");
});

test("migration : RLS tenant, journal append-only, non appliquée notée", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261228000000_action_requests.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /enable row level security/);
  assert.match(sql, /current_school_id/);
  assert.match(sql, /requester_user_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /NON appliquée en Production/);
  assert.doesNotMatch(sql, /grant (update|delete)[^;]*action_request_events/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STUDENT_ACTION_LABELS,
  STUDENT_ACTION_TYPES,
  checkStudentActionInput,
} from "../src/lib/student-actions.ts";

/** #538 — étudiant qui agit : ses demandes, routées, jamais celles d'autrui. */

const base = {
  title: "Attestation de scolarité",
  details: "Pour un dossier fictif.",
  idempotency_key: "stu-test-0001",
};

test("les actions étudiant couvrent attestation, justificatif, paiement, contestation", () => {
  for (const type of ["attestation", "absence_justification", "payment_declaration", "grade_contestation", "appointment"]) {
    assert.ok(STUDENT_ACTION_TYPES.includes(type as never), type);
    assert.ok(STUDENT_ACTION_LABELS[type], type);
  }
});

test("routage étudiant : scolarité sauf paiement déclaré vers comptabilité", () => {
  const attestation = checkStudentActionInput({ ...base, type: "attestation" });
  assert.equal(attestation.ok && attestation.handler, "registrar");
  const payment = checkStudentActionInput({ ...base, type: "payment_declaration", amount_gnf: 250000 });
  assert.equal(payment.ok && payment.handler, "accountant");
});

test("un étudiant ne crée ni congé ni approbation de bourse", () => {
  assert.equal(checkStudentActionInput({ ...base, type: "leave_request" }).ok, false);
  assert.equal(
    checkStudentActionInput({ ...base, type: "scholarship_approval", amount_gnf: 1000 }).ok,
    false
  );
});

test("route : identité depuis le lien, student_id client différent refusé, repli 503", () => {
  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-actions/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(route, /student_account_links/);
  assert.match(route, /dossier_autre_etudiant_interdit/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(route, /requester_role: "student"/);
  assert.doesNotMatch(route, /service_role|createSupabaseAdmin/);
});

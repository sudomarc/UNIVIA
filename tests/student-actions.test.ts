import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STUDENT_ACTION_LABELS,
  STUDENT_ACTION_TYPES,
  checkStudentActionInput,
} from "../src/lib/student-actions.ts";

/** Lecture seule étudiant (2026-12-23) : consultation, aucune demande web. */

const base = {
  title: "Attestation de scolarité",
  details: "Pour un dossier fictif.",
  idempotency_key: "stu-test-0001",
};

test("aucune action étudiant créable, libellés historiques conservés", () => {
  assert.deepEqual(STUDENT_ACTION_TYPES, []);
  for (const type of ["attestation", "absence_justification", "payment_declaration", "grade_contestation", "appointment"]) {
    assert.ok(STUDENT_ACTION_LABELS[type], type);
  }
});

test("toute création étudiant est refusée en lecture seule explicite", () => {
  for (const type of ["attestation", "certificate", "absence_justification", "grade_contestation", "option_enrollment", "appointment", "leave_request", "scholarship_approval"]) {
    const result = checkStudentActionInput({ ...base, type, amount_gnf: 250000 });
    assert.equal(result.ok, false, type);
    assert.equal(!result.ok && result.error, "lecture_seule_etudiant_parent", type);
    assert.equal(!result.ok && result.status, 403, type);
  }
  const payment = checkStudentActionInput({ ...base, type: "payment_declaration", amount_gnf: 250000 });
  assert.equal(payment.ok, false);
});

test("route : GET consultation conservée, POST/PATCH refusés sans écriture", () => {
  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-actions/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(route, /student_account_links/);
  assert.match(route, /export async function GET/);
  assert.match(route, /READ_ONLY_ERROR/);
  assert.match(route, /status: 403/);
  assert.doesNotMatch(route, /\.insert\(|\.update\(/);
  assert.doesNotMatch(route, /service_role|createSupabaseAdmin/);
});

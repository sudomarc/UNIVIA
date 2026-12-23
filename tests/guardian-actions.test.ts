import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUARDIAN_ACTION_TYPES, checkGuardianActionInput } from "../src/lib/guardian-actions.ts";

/** Lecture seule parent (2026-12-23) : consultation, aucune demande web. */

const base = {
  type: "outing_authorization",
  title: "Autorisation de sortie",
  details: "Sortie fictive du vendredi.",
  idempotency_key: "guard-test-0001",
};
const link = {
  school_id: "school-a",
  student_id: "student-1",
  guardian_user_id: "guardian-1",
  status: "active",
  consent_status: "granted",
  allowed_scopes: ["communications"],
  validated_by: "registrar-1",
};

test("aucune action parent créable", () => {
  assert.deepEqual(GUARDIAN_ACTION_TYPES, []);
});

test("refus lecture seule : désactivé, activé, lien parfait ou non", () => {
  for (const enabled of [false, true]) {
    for (const candidate of [link, { ...link, consent_status: "not_recorded" }, null]) {
      const result = checkGuardianActionInput(
        base, candidate, { schoolId: "school-a", studentId: "student-1" }, enabled
      );
      assert.equal(result.ok, false);
      assert.equal(result.error, "lecture_seule_etudiant_parent");
      assert.equal(result.status, 403);
    }
  }
  for (const type of ["guardian_absence_justification", "guardian_payment_declaration", "guardian_message"]) {
    const result = checkGuardianActionInput(
      { ...base, type, amount_gnf: 100000 }, link,
      { schoolId: "school-a", studentId: "student-1" }, true
    );
    assert.equal(result.ok, false, type);
  }
});

test("route : refus explicite avant toute écriture, aucune insertion", () => {
  const route = readFileSync(new URL("../src/app/api/guardian/actions/route.ts", import.meta.url), "utf8");
  assert.match(route, /READ_ONLY_ERROR/);
  assert.match(route, /status: 403/);
  assert.doesNotMatch(route, /\.insert\(|action_requests/);
});

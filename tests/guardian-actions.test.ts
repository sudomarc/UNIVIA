import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUARDIAN_ACTION_TYPES, checkGuardianActionInput } from "../src/lib/guardian-actions.ts";

/** #540 — parent dormant : fermé par défaut, fail-closed partout. */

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

test("désactivé par défaut : refus même avec un lien parfait", () => {
  const result = checkGuardianActionInput(base, link, { schoolId: "school-a", studentId: "student-1" }, false);
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.error, "module_dormant_desactive");
});

test("activé mais lien sans consentement ou hors périmètre : refus", () => {
  const noConsent = checkGuardianActionInput(
    base, { ...link, consent_status: "not_recorded" },
    { schoolId: "school-a", studentId: "student-1" }, true
  );
  assert.equal(noConsent.ok, false);
  const wrongStudent = checkGuardianActionInput(
    base, link, { schoolId: "school-a", studentId: "student-2" }, true
  );
  assert.equal(wrongStudent.ok, false);
});

test("activé + lien valide : demande routée vers la scolarité", () => {
  const result = checkGuardianActionInput(base, link, { schoolId: "school-a", studentId: "student-1" }, true);
  assert.equal(result.ok && result.handler, "registrar");
  assert.ok(GUARDIAN_ACTION_TYPES.includes("guardian_payment_declaration"));
});

test("route : garde dormante avant toute écriture", () => {
  const route = readFileSync(new URL("../src/app/api/guardian/actions/route.ts", import.meta.url), "utf8");
  assert.match(route, /guardianPortalEnabled\(\)/);
  assert.ok(route.indexOf("module_dormant_desactive") < route.indexOf("action_requests"));
});

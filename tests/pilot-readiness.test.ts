import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PILOT_GATES,
  canRecommendProduction,
  evaluatePilotReadiness,
  type PilotGateState,
} from "../src/lib/pilot-readiness.ts";

const passing: PilotGateState[] = PILOT_GATES.map((gate) => ({
  gate,
  status:
    gate === "production_authorization" || gate === "uat"
      ? "not_run"
      : "passed",
  evidence: ["synthetic-evidence"],
}));

test("toutes les portes du pilote sont connues", () => {
  assert.deepEqual(PILOT_GATES, [
    "ci",
    "identity_single",
    "tenant_isolation",
    "storage",
    "finance",
    "qr",
    "roles",
    "privacy",
    "uat",
    "production_authorization",
  ]);
});

test("l'UAT synthétique reste bloquée si une porte technique échoue", () => {
  const states = passing.map((state) =>
    state.gate === "qr" ? { ...state, status: "failed" as const } : state
  );
  assert.equal(evaluatePilotReadiness(states), "blocked");
});

test("aucune recommandation Production sans autorisation explicite", () => {
  assert.equal(evaluatePilotReadiness(passing), "blocked");
  assert.equal(canRecommendProduction(passing), "blocked");

  const withPrivacyAndAuthorization = passing.map((state) =>
    state.gate === "production_authorization" || state.gate === "uat"
      ? { ...state, status: "passed" as const }
      : state
  );
  assert.equal(evaluatePilotReadiness(withPrivacyAndAuthorization), "ready_for_uat");
  assert.equal(canRecommendProduction(withPrivacyAndAuthorization), "allowed");
});

test("une UAT non exécutée ne permet pas de sortie pilote", () => {
  const notRun = passing.map((state) =>
    state.gate === "uat" ? { ...state, status: "not_run" as const } : state
  );
  assert.equal(evaluatePilotReadiness(notRun), "blocked");
});

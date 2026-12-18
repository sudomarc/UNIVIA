import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CANDIDATE_ACTION_TYPES,
  candidateOwnsApplication,
  checkCandidateActionInput,
} from "../src/lib/candidate-actions.ts";

/** #539 — candidat : ses candidatures seulement, routage admissions/compta. */

const base = {
  title: "Dossier complété",
  details: "Pièces fictives ajoutées.",
  idempotency_key: "cand-test-0001",
};

test("types candidat : dossier, rendez-vous, frais", () => {
  assert.deepEqual(
    [...CANDIDATE_ACTION_TYPES].sort(),
    ["application_completion", "application_fee_declaration", "candidate_appointment"]
  );
});

test("routage : frais vers comptabilité, dossier vers admissions", () => {
  const fees = checkCandidateActionInput({ ...base, type: "application_fee_declaration", amount_gnf: 50000 });
  assert.equal(fees.ok && fees.handler, "accountant");
  const dossier = checkCandidateActionInput({ ...base, type: "application_completion" });
  assert.equal(dossier.ok && dossier.handler, "admissions");
});

test("candidature d'autrui refusée", () => {
  assert.equal(candidateOwnsApplication({ candidate_id: "c1", school_id: "s1" }, "c1"), true);
  assert.equal(candidateOwnsApplication({ candidate_id: "c1", school_id: "s1" }, "c2"), false);
  assert.equal(candidateOwnsApplication(null, "c1"), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  cohortProposal,
  defaultCohortOutcome,
  progressionCohortErrorLabel,
  validateCohortDecision,
  type ProgressionCohortRow,
} from "../src/lib/progression-cohort.ts";

/**
 * #189 — écran cohorte de progression : proposition seulement depuis
 * un résultat validé et une règle active, écart = décision manuelle
 * motivée, aucune règle par défaut inventée.
 */

const ACTIVE_RULE = {
  is_active: true,
  min_credits_to_progress: 30,
  allow_repeat_year: true,
  max_repeat_count: 2,
  allow_makeup_exams: true,
};

function row(patch: Partial<ProgressionCohortRow> = {}): ProgressionCohortRow {
  return {
    resultId: "result-1",
    pathId: "path-1",
    academicYearId: "year-1",
    studentName: "Étudiante Fictive",
    resultStatus: "validated",
    resultDecision: "admitted",
    creditsEarned: 60,
    rule: ACTIVE_RULE,
    repeatCount: 0,
    decidedOutcome: null,
    ...patch,
  };
}

test("proposal derives from validated result and active rule only", () => {
  const proposal = cohortProposal(row());
  assert.equal(proposal.state, "proposition");
  assert.equal(defaultCohortOutcome(row()), "admitted");

  for (const patch of [
    { rule: null },
    { rule: { ...ACTIVE_RULE, is_active: false } },
    { resultStatus: "calculated" },
    { creditsEarned: 10 },
  ]) {
    const manual = cohortProposal(row(patch));
    assert.equal(manual.state, "decision_manuelle_requise", JSON.stringify(patch));
    assert.equal(defaultCohortOutcome(row(patch)), "", "nothing imposed by default");
  }
});

test("following the proposal needs no reason, deviation requires one", () => {
  assert.deepEqual(
    validateCohortDecision({ row: row(), outcome: "admitted", reason: "" }),
    { ok: true, isManual: false }
  );
  assert.deepEqual(
    validateCohortDecision({ row: row(), outcome: "repeating", reason: "" }),
    { ok: false, error: "motif_decision_manuelle_requis" }
  );
  assert.deepEqual(
    validateCohortDecision({
      row: row(),
      outcome: "repeating",
      reason: "Décision du jury du 12 décembre",
    }),
    { ok: true, isManual: true }
  );
});

test("without a validated rule every decision is manual and motivated", () => {
  const noRule = row({ rule: null });
  assert.equal(
    validateCohortDecision({ row: noRule, outcome: "admitted", reason: "" }).ok,
    false
  );
  assert.deepEqual(
    validateCohortDecision({
      row: noRule,
      outcome: "admitted",
      reason: "Jury souverain, règle non encore validée",
    }),
    { ok: true, isManual: true }
  );
});

test("missing path or outcome blocks the decision honestly", () => {
  assert.deepEqual(
    validateCohortDecision({ row: row({ pathId: null }), outcome: "admitted", reason: "x".repeat(5) }),
    { ok: false, error: "parcours_introuvable" }
  );
  assert.deepEqual(
    validateCohortDecision({ row: row(), outcome: "", reason: "" }),
    { ok: false, error: "decision_requise" }
  );
  assert.match(progressionCohortErrorLabel("decision_deja_enregistree"), /existe déjà/);
});

test("cohort screen is wired in scolarité page through the tenant API", () => {
  assert.ok(existsSync("src/components/schools/ProgressionCohort.tsx"));
  const page = readFileSync("src/app/[slug]/scolarite/page.tsx", "utf8");
  assert.match(page, /ProgressionCohort/);
  assert.match(page, /student_progressions/);
  assert.match(page, /cohortUnavailable/);
  const component = readFileSync("src/components/schools/ProgressionCohort.tsx", "utf8");
  assert.match(component, /student-progressions/);
  assert.match(component, /Décision manuelle requise/);
  assert.match(component, /Fonctionnalité non déployée/);
});

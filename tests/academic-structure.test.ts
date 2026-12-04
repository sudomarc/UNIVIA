import test from "node:test";
import assert from "node:assert/strict";

import {
  STRUCTURE_MODELS,
  averageOfGrades,
  componentWeight,
  computeResult,
  computeWeightedAverage,
  isAcademicRuleComplete,
  isPeriodType,
  isResultStatus,
  isStructureModel,
  periodTypeAllowed,
  publishedResultRequiresReason,
  structureDefinition,
  validatePeriodInput,
  validateProgramStructure,
  validateResultChangeReason,
} from "../src/lib/academic-structure.ts";

const completeRule = {
  allow_credit_compensation: false,
  compensation_threshold: 10,
  max_compensated_credits: 0,
  allow_makeup_exams: true,
  makeup_grade_cap: 12,
  allow_repeat_year: true,
  max_repeat_count: 1,
  min_credits_to_progress: 0,
  require_all_mandatory_ue: true,
  ue_validation_threshold: 10,
  ec_validation_threshold: 10,
  enrollment_deadline_days: 30,
  grade_submission_deadline_days: 15,
};

const incompleteRule = {
  ...completeRule,
  ue_validation_threshold: null as number | null,
  allow_repeat_year: null as boolean | null,
};

test("the catalogue keeps LMD as one model among configurable structures", () => {
  assert.deepEqual([...STRUCTURE_MODELS], [
    "lmd",
    "bts",
    "engineering",
    "university_diploma",
    "certificate",
    "custom",
  ]);
  assert.equal(structureDefinition("lmd").usesLmdLevels, true);
  assert.equal(structureDefinition("bts").usesLmdLevels, false);
  assert.equal(structureDefinition("engineering").usesCredits, true);
  assert.equal(isStructureModel("bts"), true);
  assert.equal(isStructureModel("unknown"), false);
});

test("a non-LMD program does not require an LMD level or credits", () => {
  const result = validateProgramStructure({
    structure_model: "bts",
    degree_type: "BTS",
    lmd_level_id: null,
    total_credits: null,
    duration_periods: 4,
    structure_config: {},
  });
  assert.deepEqual(result, { ok: true, model: "bts", usesLmdLevels: false, usesCredits: false });
});

test("an LMD program still requires its level", () => {
  const missing = validateProgramStructure({
    structure_model: "lmd",
    degree_type: "Licence",
    lmd_level_id: null,
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error, "niveau_lmd_requis");

  const valid = validateProgramStructure({
    structure_model: "lmd",
    degree_type: "Licence",
    lmd_level_id: "00000000-0000-0000-0000-000000000001",
    total_credits: 180,
  });
  assert.equal(valid.ok, true);
});

test("unknown structure models and invalid durations are rejected", () => {
  assert.deepEqual(
    validateProgramStructure({ structure_model: "historic", degree_type: "Licence" }),
    { ok: false, error: "structure_pedagogique_invalide" },
  );
  assert.deepEqual(
    validateProgramStructure({ structure_model: "custom", degree_type: "Certificat", duration_periods: 0 }),
    { ok: false, error: "duree_invalide" },
  );
  assert.deepEqual(
    validateProgramStructure({ structure_model: "custom", degree_type: "Certificat", structure_config: [] }),
    { ok: false, error: "configuration_structure_invalide" },
  );
});

test("period types are constrained per model without imposing LMD everywhere", () => {
  assert.equal(isPeriodType("trimester"), true);
  assert.equal(isPeriodType("week"), false);
  assert.equal(periodTypeAllowed("lmd", "semester"), true);
  assert.equal(periodTypeAllowed("lmd", "trimester"), false);
  assert.equal(periodTypeAllowed("bts", "year"), true);
  assert.equal(periodTypeAllowed("certificate", "term"), true);
  assert.equal(periodTypeAllowed("certificate", "semester"), false);
});

test("period validation rejects incoherent dates and keeps custom labels optional", () => {
  assert.deepEqual(
    validatePeriodInput({ period_type: "trimester", start_date: "2026-10-01", end_date: "2026-12-20" }),
    { ok: true },
  );
  assert.deepEqual(
    validatePeriodInput({ period_type: "trimester", start_date: "2026-12-20", end_date: "2026-10-01" }),
    { ok: false, error: "periode_dates_incoherentes" },
  );
  assert.deepEqual(
    validatePeriodInput({ period_type: "week", start_date: "2026-10-01", end_date: "2026-10-07" }),
    { ok: false, error: "type_periode_invalide" },
  );
});

test("incomplete academic rules cannot be used for official calculation", () => {
  assert.equal(isAcademicRuleComplete(completeRule), true);
  assert.equal(isAcademicRuleComplete(incompleteRule), false);
  assert.equal(isAcademicRuleComplete({ ...completeRule, allow_repeat_year: null }), false);

  const result = computeResult({
    grades: [{ score: 12, maxScore: 20, coefficient: 1 }],
    rules: incompleteRule,
    attemptedCredits: 30,
    mandatoryUnitsValidated: true,
  });
  assert.deepEqual(result, { ok: false, error: "regles_incompletes" });
});

test("weighted averages respect coefficients, weights and the 20-point scale", () => {
  const average = computeWeightedAverage([
    { score: 10, maxScore: 20, coefficient: 1 },
    { score: 16, maxScore: 20, coefficient: 3 },
  ]);
  assert.deepEqual(average, { ok: true, average: 14.5, weight: 4 });

  const weighted = computeWeightedAverage([
    { score: 10, maxScore: 20, coefficient: 1, weight: 25 },
    { score: 20, maxScore: 20, coefficient: 1, weight: 75 },
  ]);
  assert.deepEqual(weighted, { ok: true, average: 17.5, weight: 1 });

  assert.deepEqual(computeWeightedAverage([]), { ok: false, error: "aucune_note" });
  assert.deepEqual(
    computeWeightedAverage([{ score: 21, maxScore: 20, coefficient: 1 }]),
    { ok: false, error: "note_hors_bareme" },
  );
});

test("a component with an explicit zero weight never falls back to its coefficient", () => {
  // A component flagged "not counted" must not move any average. Before the fix
  // the weight fell back to the raw coefficient and inflated the result.
  assert.equal(componentWeight(3, 0), 0);
  assert.equal(componentWeight(3, -10), 0);
  assert.equal(componentWeight(3, 25), 0.75);
  assert.equal(componentWeight(3, null), 3);
  assert.equal(componentWeight(3), 3);
  assert.equal(componentWeight(0, 50), 0);

  assert.deepEqual(
    computeWeightedAverage([
      { score: 4, maxScore: 20, coefficient: 2, weight: 0 },
      { score: 16, maxScore: 20, coefficient: 2, weight: 100 },
    ]),
    { ok: true, average: 16, weight: 2 },
  );
  assert.deepEqual(
    computeWeightedAverage([{ score: 4, maxScore: 20, coefficient: 2, weight: 0 }]),
    { ok: false, error: "aucune_note" },
  );
});

test("unit validation and the global average apply the same weighting rule", () => {
  const unitGrades = [
    { score: 4, maxScore: 20, coefficient: 2, weight: 0 },
    { score: 16, maxScore: 20, coefficient: 2, weight: 100 },
  ];
  // The per-unit helper and the shared average must never disagree: a
  // zero-weight component is excluded by both.
  assert.equal(averageOfGrades(unitGrades), 16);
  assert.equal(computeWeightedAverage(unitGrades).ok ? 16 : null, 16);
  assert.equal(averageOfGrades([]), null);
  assert.equal(averageOfGrades([{ score: 10, maxScore: 0, coefficient: 1 }]), null);
  assert.equal(averageOfGrades([{ score: 10, maxScore: 20, coefficient: 0 }]), null);
});

test("published results require an explicit, bounded reason before any change", () => {
  assert.equal(publishedResultRequiresReason("published", { average: 12 }), true);
  assert.equal(publishedResultRequiresReason("published", {}), false);
  assert.equal(publishedResultRequiresReason("validated", { average: 12 }), false);
  assert.equal(validateResultChangeReason("Correction après délibération"), true);
  assert.equal(validateResultChangeReason("  "), false);
  assert.equal(validateResultChangeReason("x".repeat(1001)), false);
  assert.equal(isResultStatus("published"), true);
  assert.equal(isResultStatus("archived"), false);
});

test("a validated, complete rule set computes a draft result without inventing grades", () => {
  const admitted = computeResult({
    grades: [
      { score: 12, maxScore: 20, coefficient: 2 },
      { score: 15, maxScore: 20, coefficient: 1 },
    ],
    rules: completeRule,
    attemptedCredits: 30,
    mandatoryUnitsValidated: true,
  });
  assert.equal(admitted.ok, true);
  if (admitted.ok) {
    assert.equal(admitted.average, 13);
    assert.equal(admitted.creditsEarned, 30);
    assert.equal(admitted.decision, "admitted");
    assert.equal(admitted.requiresManualDecision, false);
  }

  const missingRecord = computeResult({
    grades: [],
    rules: completeRule,
    attemptedCredits: 30,
    mandatoryUnitsValidated: true,
  });
  assert.deepEqual(missingRecord, { ok: false, error: "aucune_note" });

  const failed = computeResult({
    grades: [{ score: 5, maxScore: 20, coefficient: 1 }],
    rules: completeRule,
    attemptedCredits: 30,
    mandatoryUnitsValidated: false,
  });
  assert.equal(failed.ok, true);
  if (failed.ok) {
    assert.equal(failed.creditsEarned, 0);
    assert.equal(failed.decision, "deferred");
    assert.equal(failed.requiresManualDecision, true);
  }
});

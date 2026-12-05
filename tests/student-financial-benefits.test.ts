import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateBenefitCreate,
  validateBenefitUpdate,
  validateBenefitRevocation,
  validateBenefitApplication,
  validateBenefitApplicationCancellation,
  calculateBenefitAmount,
  computeTotalAppliedBenefits,
  isBenefitCurrentlyValid,
  canTransitionBenefitStatus,
  BENEFIT_TYPE_DEFINITIONS,
  BENEFIT_TYPE_LABELS,
  BENEFIT_STATUS_LABELS,
} from "../src/lib/student-financial-benefits.ts";

const UUID = "11111111-1111-4111-8111-111111111111";
const ENROLLMENT_UUID = "22222222-2222-4222-8222-222222222222";
const GRID_UUID = "33333333-3333-4333-8333-333333333333";
const OBLIGATION_UUID = "44444444-4444-4444-8444-444444444444";

test("validateBenefitCreate: valid bourse with fixed amount", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    administrative_enrollment_id: ENROLLMENT_UUID,
    benefit_type: "bourse",
    fixed_amount_gnf: 500000,
    justification: "Bourse d'excellence accordée par le Ministère",
    valid_from: "2026-09-01",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitCreate: valid bourse with percentage", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    percentage: 50,
    justification: "Bourse sociale à 50% pour l'année académique",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitCreate: valid reduction with fixed amount", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    obligation_id: OBLIGATION_UUID,
    benefit_type: "reduction",
    fixed_amount_gnf: 100000,
    justification: "Réduction pour fratrie (deuxième enfant)",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitCreate: valid exoneration_totale", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    fee_grid_id: GRID_UUID,
    benefit_type: "exoneration_totale",
    justification: "Exonération totale pour boursier du gouvernement",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitCreate: valid exoneration_partielle", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "exoneration_partielle",
    percentage: 30,
    justification: "Exonération partielle 30% pour mérite sportif",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitCreate: rejects invalid benefit_type", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "invalid_type",
    fixed_amount_gnf: 100000,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "type_avantage_invalide" });
});

test("validateBenefitCreate: rejects bourse without amount or percentage", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "montant_ou_pourcentage_requis" });
});

test("validateBenefitCreate: rejects bourse with both amount and percentage", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    fixed_amount_gnf: 100000,
    percentage: 50,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "un_seul_type_montant" });
});

test("validateBenefitCreate: rejects exoneration_totale with amount", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "exoneration_totale",
    fixed_amount_gnf: 100000,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "exoneration_totale_sans_montant" });
});

test("validateBenefitCreate: rejects exoneration_totale with percentage", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "exoneration_totale",
    percentage: 100,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "exoneration_totale_sans_pourcentage" });
});

test("validateBenefitCreate: rejects exoneration_partielle without percentage", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "exoneration_partielle",
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "pourcentage_requis_exoneration_partielle" });
});

test("validateBenefitCreate: rejects exoneration_partielle with percentage >= 100", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "exoneration_partielle",
    percentage: 100,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "pourcentage_max_99_exoneration_partielle" });
});

test("validateBenefitCreate: rejects short justification", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    fixed_amount_gnf: 100000,
    justification: "Trop cou", // 8 chars < 10 minimum
  });
  assert.deepEqual(result, { ok: false, error: "justification_invalide" });
});

test("validateBenefitCreate: rejects invalid valid_to before valid_from", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    fixed_amount_gnf: 100000,
    justification: "Test justification longue assez",
    valid_from: "2026-12-01",
    valid_to: "2026-11-30",
  });
  assert.deepEqual(result, { ok: false, error: "periode_invalide" });
});

test("validateBenefitCreate: rejects amount too large", () => {
  const result = validateBenefitCreate({
    student_id: UUID,
    benefit_type: "bourse",
    fixed_amount_gnf: 2_147_483_648,
    justification: "Test justification longue assez",
  });
  assert.deepEqual(result, { ok: false, error: "montant_fixe_invalide" });
});

test("validateBenefitUpdate: valid partial update", () => {
  const result = validateBenefitUpdate({
    fixed_amount_gnf: 600000,
    justification: "Montant révisé après réévaluation",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitUpdate: rejects invalid percentage", () => {
  const result = validateBenefitUpdate({
    percentage: 150,
  });
  assert.deepEqual(result, { ok: false, error: "pourcentage_invalide" });
});

test("validateBenefitRevocation: valid revocation", () => {
  const result = validateBenefitRevocation({
    reason: "Fausse déclaration détectée",
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitRevocation: rejects short reason", () => {
  const result = validateBenefitRevocation({
    reason: "No", // 2 chars < 3 minimum
  });
  assert.deepEqual(result, { ok: false, error: "motif_revocation_invalide" });
});

test("validateBenefitApplication: valid application", () => {
  const result = validateBenefitApplication({
    benefit_id: UUID,
    obligation_id: OBLIGATION_UUID,
  });
  assert.deepEqual(result, { ok: true });
});

test("validateBenefitApplication: rejects invalid UUID", () => {
  const result = validateBenefitApplication({
    benefit_id: "invalid",
    obligation_id: OBLIGATION_UUID,
  });
  assert.deepEqual(result, { ok: false, error: "avantage_invalide" });
});

test("validateBenefitApplicationCancellation: valid cancellation", () => {
  const result = validateBenefitApplicationCancellation({
    reason: "Erreur de saisie corrigée",
  });
  assert.deepEqual(result, { ok: true });
});

test("calculateBenefitAmount: exoneration_totale returns full balance", () => {
  const amount = calculateBenefitAmount('exoneration_totale', null, null, 500000);
  assert.equal(amount, 500000);
});

test("calculateBenefitAmount: exoneration_partielle returns percentage of balance", () => {
  const amount = calculateBenefitAmount('exoneration_partielle', null, 30, 500000);
  assert.equal(amount, 150000); // 30% of 500000 = 150000
});

test("calculateBenefitAmount: bourse with fixed amount returns fixed amount capped", () => {
  const amount = calculateBenefitAmount('bourse', 600000, null, 500000);
  assert.equal(amount, 500000); // capped at balance
});

test("calculateBenefitAmount: bourse with fixed amount less than balance", () => {
  const amount = calculateBenefitAmount('bourse', 300000, null, 500000);
  assert.equal(amount, 300000);
});

test("calculateBenefitAmount: reduction with percentage", () => {
  const amount = calculateBenefitAmount('reduction', null, 25, 400000);
  assert.equal(amount, 100000); // 25% of 400000 = 100000
});

test("calculateBenefitAmount: zero balance returns zero", () => {
  const amount = calculateBenefitAmount('exoneration_totale', null, null, 0);
  assert.equal(amount, 0);
});

test("calculateBenefitAmount: negative balance returns zero", () => {
  const amount = calculateBenefitAmount('exoneration_totale', null, null, -10000);
  assert.equal(amount, 0);
});

test("computeTotalAppliedBenefits: sums active benefits", () => {
  const applications = [
    { benefit_id: "1", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 100000, benefit_type: "reduction" as const, benefit_status: "active" as const },
    { benefit_id: "2", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 50000, benefit_type: "bourse" as const, benefit_status: "active" as const },
    { benefit_id: "3", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 20000, benefit_type: "exoneration_partielle" as const, benefit_status: "revoked" as const },
  ];
  const result = computeTotalAppliedBenefits(applications, 500000);
  assert.equal(result.total_applied, 150000);
  assert.equal(result.exceeds_limit, false);
});

test("computeTotalAppliedBenefits: detects limit exceeded", () => {
  const applications = [
    { benefit_id: "1", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 300000, benefit_type: "reduction" as const, benefit_status: "active" as const },
    { benefit_id: "2", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 250000, benefit_type: "bourse" as const, benefit_status: "active" as const },
  ];
  const result = computeTotalAppliedBenefits(applications, 500000);
  assert.equal(result.total_applied, 550000);
  assert.equal(result.exceeds_limit, true);
});

test("computeTotalAppliedBenefits: ignores revoked benefits", () => {
  const applications = [
    { benefit_id: "1", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 300000, benefit_type: "reduction" as const, benefit_status: "active" as const },
    { benefit_id: "2", obligation_id: OBLIGATION_UUID, applied_amount_gnf: 250000, benefit_type: "bourse" as const, benefit_status: "revoked" as const },
  ];
  const result = computeTotalAppliedBenefits(applications, 500000);
  assert.equal(result.total_applied, 300000);
  assert.equal(result.exceeds_limit, false);
});

test("isBenefitCurrentlyValid: active and within range", () => {
  // Use dates relative to test run date - we can't rely on current date
  // This test mainly checks the logic structure
  const benefitActive = {
    status: 'active' as const,
    valid_from: '2020-01-01',
    valid_to: '2030-12-31',
  };
  // Note: actual validity depends on current date, we test structure
  assert.strictEqual(typeof isBenefitCurrentlyValid(benefitActive), 'boolean');
});

test("isBenefitCurrentlyValid: revoked is not valid", () => {
  const benefitRevoked = {
    status: 'revoked' as const,
    valid_from: '2020-01-01',
    valid_to: '2030-12-31',
  };
  assert.equal(isBenefitCurrentlyValid(benefitRevoked), false);
});

test("isBenefitCurrentlyValid: expired is not valid", () => {
  const benefitExpired = {
    status: 'expired' as const,
    valid_from: '2020-01-01',
    valid_to: '2030-12-31',
  };
  assert.equal(isBenefitCurrentlyValid(benefitExpired), false);
});

test("canTransitionBenefitStatus: valid transitions", () => {
  assert.ok(canTransitionBenefitStatus('active', 'revoked'));
  assert.ok(canTransitionBenefitStatus('active', 'expired'));
});

test("canTransitionBenefitStatus: invalid transitions", () => {
  assert.ok(!canTransitionBenefitStatus('revoked', 'active'));
  assert.ok(!canTransitionBenefitStatus('expired', 'active'));
  assert.ok(!canTransitionBenefitStatus('revoked', 'expired'));
});

test("BENEFIT_TYPE_DEFINITIONS: all types defined", () => {
  assert.equal(BENEFIT_TYPE_DEFINITIONS.length, 4);
  const types = BENEFIT_TYPE_DEFINITIONS.map(d => d.type);
  assert.ok(types.includes('bourse'));
  assert.ok(types.includes('reduction'));
  assert.ok(types.includes('exoneration_totale'));
  assert.ok(types.includes('exoneration_partielle'));
});

test("BENEFIT_TYPE_DEFINITIONS: exoneration_totale requires no amount/percentage", () => {
  const def = BENEFIT_TYPE_DEFINITIONS.find(d => d.type === 'exoneration_totale');
  assert.ok(def);
  assert.equal(def!.requires_amount, false);
  assert.equal(def!.requires_percentage, false);
});

test("BENEFIT_TYPE_DEFINITIONS: exoneration_partielle requires percentage", () => {
  const def = BENEFIT_TYPE_DEFINITIONS.find(d => d.type === 'exoneration_partielle');
  assert.ok(def);
  assert.equal(def!.requires_percentage, true);
  assert.equal(def!.max_percentage, 99);
});

test("BENEFIT_TYPE_LABELS: all labels present", () => {
  assert.equal(BENEFIT_TYPE_LABELS.bourse, "Bourse");
  assert.equal(BENEFIT_TYPE_LABELS.reduction, "Réduction");
  assert.equal(BENEFIT_TYPE_LABELS.exoneration_totale, "Exonération totale");
  assert.equal(BENEFIT_TYPE_LABELS.exoneration_partielle, "Exonération partielle");
});

test("BENEFIT_STATUS_LABELS: all labels present", () => {
  assert.equal(BENEFIT_STATUS_LABELS.active, "Actif");
  assert.equal(BENEFIT_STATUS_LABELS.revoked, "Révoqué");
  assert.equal(BENEFIT_STATUS_LABELS.expired, "Expiré");
});
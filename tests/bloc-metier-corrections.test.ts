import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkScholarshipModification,
  parseScholarshipModification,
} from "../src/lib/scholarship.ts";
import {
  installmentRemainingGnf,
  parseInstallmentPlanChange,
} from "../src/lib/payment-method.ts";
import {
  checkCorrectionValidation,
  checkPostPublicationCorrection,
} from "../src/lib/grade-lifecycle.ts";
import { buildObligations } from "../src/lib/overdue.ts";
import { createDemoState, DEMO_SLUG, DEMO_STUDENT_ID } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

/**
 * Bloc métier — corrections traçables (#314, #313, #185).
 * Données 100 % synthétiques, aucune Production.
 */

const api = (
  state: ReturnType<typeof createDemoState>,
  actor: Parameters<typeof handleDemoApi>[1],
  method: string,
  path: string,
  body: Record<string, unknown> = {}
) => handleDemoApi(state, actor, method, path, body);
const json = (result: ReturnType<typeof handleDemoApi>) =>
  result.json as Record<string, any>;

test("#314 modification de décision : motif obligatoire, Direction seule, jamais après application", () => {
  assert.equal(
    parseScholarshipModification({
      kind: "reduction",
      percentage: 50,
      reason: "Décision révisée",
      modification_reason: "Revenu familial réévalué",
    }).ok,
    true
  );
  assert.deepEqual(
    parseScholarshipModification({
      kind: "reduction",
      percentage: 50,
      reason: "Décision révisée",
    }),
    { ok: false, error: "motif_modification_requis" }
  );
  for (const role of ["admin", "accountant", "registrar", "teacher"]) {
    assert.deepEqual(
      checkScholarshipModification({ role, status: "active", alreadyApplied: false }),
      { allowed: false, error: "permission_direction_requise" }
    );
  }
  assert.deepEqual(
    checkScholarshipModification({ role: "director", status: "superseded", alreadyApplied: false }),
    { allowed: false, error: "avantage_non_actif" }
  );
  assert.deepEqual(
    checkScholarshipModification({ role: "director", status: "active", alreadyApplied: true }),
    { allowed: false, error: "avantage_deja_applique_modification_refusee" }
  );
});

test("#313 changement d'échéancier : motif obligatoire, reste dû exact", () => {
  assert.deepEqual(parseInstallmentPlanChange({ action: "cancel" }), {
    ok: false,
    error: "motif_changement_echeancier_requis",
  });
  assert.equal(
    parseInstallmentPlanChange({
      action: "modify",
      reason: "Report demandé par la famille",
      count: 4,
      first_due_date: "2027-02-01",
      interval_days: 30,
    }).ok,
    true
  );
  assert.equal(
    parseInstallmentPlanChange({
      action: "modify",
      reason: "Report demandé",
      count: 25,
      first_due_date: "2027-02-01",
      interval_days: 30,
    }).ok,
    false
  );
  assert.equal(
    installmentRemainingGnf({ feeAmountGnf: 1_500_000, coverageGnf: 500_000 }),
    1_000_000
  );
  assert.equal(
    installmentRemainingGnf({ feeAmountGnf: 1_500_000, coverageGnf: 2_000_000 }),
    0
  );
});

test("#316 un échéancier annulé ou remplacé ne compte plus, le frais refait foi sans double compte", () => {
  const obligations = buildObligations({
    installments: [
      {
        student_id: "eleve-1",
        fee_id: "frais-1",
        amount_gnf: 500_000,
        due_date: "2026-12-01",
        status: "cancelled",
      },
      {
        student_id: "eleve-1",
        fee_id: "frais-1",
        amount_gnf: 500_000,
        due_date: "2026-12-01",
        status: "superseded",
      },
    ],
    fees: [
      { id: "frais-1", classe_id: "classe-1", montant_gnf: 1_500_000, echeance: "2026-12-15" },
    ],
    students: [{ id: "eleve-1", classe_id: "classe-1" }],
    coverageByStudentFee: new Map([["eleve-1:frais-1", 500_000]]),
    todayIso: "2026-12-30",
  });
  assert.equal(obligations.length, 1);
  assert.equal(obligations[0].source, "fee");
  assert.equal(obligations[0].remaining_gnf, 1_000_000);
});

test("#185 correction post-publication : Scolarité/Direction, motif, validation par un autre", () => {
  assert.deepEqual(
    checkPostPublicationCorrection({ role: "teacher", reason: "Erreur constatée", status: "submitted" }),
    { allowed: false, error: "correction_post_publication_reservee" }
  );
  assert.deepEqual(
    checkPostPublicationCorrection({ role: "registrar", reason: "", status: "submitted" }),
    { allowed: false, error: "motif_correction_requis" }
  );
  assert.deepEqual(
    checkPostPublicationCorrection({ role: "director", reason: "Erreur constatée", status: "draft" }),
    { allowed: false, error: "correction_post_publication_soumission_requise" }
  );
  assert.equal(
    checkPostPublicationCorrection({ role: "registrar", reason: "Erreur constatée", status: "submitted" }).allowed,
    true
  );
  assert.deepEqual(
    checkCorrectionValidation({
      role: "registrar",
      status: "submitted",
      enteredBy: "user-a",
      validatorId: "user-a",
      previousStatus: "published",
    }),
    { allowed: false, error: "validation_par_auteur_refusee" }
  );
  assert.equal(
    checkCorrectionValidation({
      role: "director",
      status: "submitted",
      enteredBy: "user-a",
      validatorId: "user-b",
      previousStatus: "published",
    }).allowed,
    true
  );
  assert.deepEqual(
    checkCorrectionValidation({
      role: "teacher",
      status: "submitted",
      enteredBy: "user-a",
      validatorId: "user-b",
      previousStatus: "published",
    }),
    { allowed: false, error: "role_non_autorise" }
  );
});

test("migration : révisions traçables, historique append-only, RPC gardés par rôle", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20270105000100_bloc_metier_corrections_tracables.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /'active', 'revoked', 'expired', 'superseded'/);
  assert.match(sql, /supersedes_id/);
  assert.match(sql, /modification_reason/);
  assert.match(sql, /create or replace function public\.modify_scholarship_decision/);
  assert.match(sql, /avantage_deja_applique_modification_refusee/);
  assert.match(sql, /current_school_role\(\)\) <> 'director'/);
  assert.match(sql, /create table if not exists public\.installment_plan_changes/);
  assert.match(sql, /grant select, insert on public\.installment_plan_changes to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*(update|delete)[^;]*installment_plan_changes to authenticated/);
  assert.match(sql, /create or replace function public\.modify_installment_plan/);
  assert.match(sql, /create or replace function public\.cancel_installment_plan/);
  assert.match(sql, /validation_status in \('validated', 'legacy'\)/);
  assert.match(sql, /installment_entry_not_deletable/);
  assert.match(sql, /create or replace function public\.validate_student_grade/);
  assert.match(sql, /validation_par_auteur_refusee/);
  assert.match(sql, /result_recalculation_required/);
});

test("routes : gardes serveur des trois chemins de correction", () => {
  const scholarshipPatch = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/scholarships/[id]/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(scholarshipPatch, /access\.role !== "director"/);
  assert.match(scholarshipPatch, /modify_scholarship_decision/);
  assert.match(scholarshipPatch, /fonctionnalite_non_deployee/);

  const installments = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/installment-plans/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(installments, /export async function PATCH/);
  assert.match(installments, /modify_installment_plan/);
  assert.match(installments, /cancel_installment_plan/);
  assert.match(installments, /finance_write/);

  const grades = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-grades/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(grades, /post_publication_correction/);
  assert.match(grades, /checkPostPublicationCorrection/);
  assert.match(grades, /resultat_publie_verrouille/);
  assert.match(grades, /validate_student_grade/);
  assert.match(grades, /checkCorrectionValidation/);
});

test("démo parité #314 : la Direction modifie, l'ancienne décision reste lisible, la comptabilité est refusée", () => {
  const state = createDemoState();
  const refused = api(
    state,
    "accountant",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/scholarships/demo1-scholarship-001`,
    {
      kind: "bourse",
      amount_gnf: 600_000,
      reason: "Bourse réévaluée (démo)",
      modification_reason: "Résultats confirmés (démo)",
    }
  );
  assert.equal(refused.status, 403);

  const modified = api(
    state,
    "director",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/scholarships/demo1-scholarship-001`,
    {
      kind: "bourse",
      amount_gnf: 600_000,
      reason: "Bourse réévaluée (démo)",
      modification_reason: "Résultats confirmés (démo)",
    }
  );
  assert.equal(modified.status, 200);
  assert.equal(json(modified).scholarship.revision, 2);
  assert.equal(json(modified).scholarship.supersedes_id, "demo1-scholarship-001");

  const list = json(
    api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/scholarships`)
  );
  const old = list.scholarships.find((item: any) => item.id === "demo1-scholarship-001");
  assert.equal(old.status, "superseded");
  assert.equal(old.superseded_by_id, json(modified).scholarship.id);
});

test("démo parité #313 : modification sur reste dû puis annulation, historique conservé", () => {
  const state = createDemoState();
  const before = json(
    api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/installment-plans`)
  );
  const pending = before.installments.filter((item: any) => item.status === "pending");
  assert.equal(pending.length, 3);
  const feeId = pending[0].fee_id;
  const total = pending.reduce((sum: number, item: any) => sum + item.amount_gnf, 0);

  const refused = api(
    state,
    "director",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/installment-plans`,
    { student_id: DEMO_STUDENT_ID, fee_id: feeId, action: "cancel", reason: "Test refus" }
  );
  assert.equal(refused.status, 403);

  const modified = api(
    state,
    "accountant",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/installment-plans`,
    {
      student_id: DEMO_STUDENT_ID,
      fee_id: feeId,
      action: "modify",
      reason: "Report demandé par la famille (démo)",
      count: 2,
      first_due_date: "2027-02-01",
      interval_days: 30,
    }
  );
  assert.equal(modified.status, 200);
  assert.equal(json(modified).plan.plan_revision, 2);
  const newEntries = json(modified).installments;
  assert.equal(newEntries.length, 2);
  assert.equal(
    newEntries.reduce((sum: number, item: any) => sum + item.amount_gnf, 0),
    json(modified).plan.remaining_gnf
  );
  assert.ok(json(modified).plan.remaining_gnf <= total);

  const cancelled = api(
    state,
    "accountant",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/installment-plans`,
    {
      student_id: DEMO_STUDENT_ID,
      fee_id: feeId,
      action: "cancel",
      reason: "Famille paiera en une fois (démo)",
    }
  );
  assert.equal(cancelled.status, 200);
  assert.equal(json(cancelled).cancelled.cancelled_count, 2);

  const after = json(
    api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/accounting/installment-plans`)
  );
  assert.equal(after.installments.filter((item: any) => item.status === "pending").length, 0);
  assert.equal(after.installments.filter((item: any) => item.status === "superseded").length, 3);
  assert.equal(after.installments.filter((item: any) => item.status === "cancelled").length, 2);
  assert.equal(state.installmentPlanChanges.length, 2);
});

test("démo parité #185 : correction post-publication soumise, validée par un autre, ancienne remplacée", () => {
  const state = createDemoState();
  const locked = api(state, "registrar", "POST", `/api/schools/${DEMO_SLUG}/student-grades`, {
    student_id: DEMO_STUDENT_ID,
    score: 13,
    status: "submitted",
    supersedes_id: "demo1-grade-published",
    correction_reason: "Erreur de saisie constatée",
  });
  assert.equal(locked.status, 409);
  assert.equal(json(locked).error, "resultat_publie_verrouille");

  const teacherRefused = api(state, "teacher", "POST", `/api/schools/${DEMO_SLUG}/student-grades`, {
    student_id: DEMO_STUDENT_ID,
    score: 13,
    status: "submitted",
    correction_reason: "Erreur de saisie constatée",
    post_publication_correction: true,
  });
  assert.equal(teacherRefused.status, 403);

  const correction = api(state, "registrar", "POST", `/api/schools/${DEMO_SLUG}/student-grades`, {
    student_id: DEMO_STUDENT_ID,
    score: 13,
    status: "submitted",
    correction_reason: "Erreur de saisie constatée",
    post_publication_correction: true,
  });
  assert.equal(correction.status, 201);
  assert.equal(json(correction).validation_required, true);
  const correctionId = json(correction).student_assessment_grade.id;
  // L'ancienne note publiée reste en vigueur avant validation.
  assert.equal(
    state.gradeTasks.find((item) => item.id === "demo1-grade-published")?.status,
    "published"
  );

  const selfValidation = api(state, "registrar", "PATCH", `/api/schools/${DEMO_SLUG}/student-grades`, {
    id: correctionId,
    action: "validate",
  });
  assert.equal(selfValidation.status, 422);
  assert.equal(json(selfValidation).error, "validation_par_auteur_refusee");

  const validated = api(state, "director", "PATCH", `/api/schools/${DEMO_SLUG}/student-grades`, {
    id: correctionId,
    action: "validate",
  });
  assert.equal(validated.status, 200);
  assert.equal(json(validated).result_recalculation_required, true);
  assert.equal(
    state.gradeTasks.find((item) => item.id === "demo1-grade-published")?.status,
    "superseded"
  );
  assert.equal(
    state.gradeTasks.find((item) => item.id === correctionId)?.status,
    "validated"
  );
});

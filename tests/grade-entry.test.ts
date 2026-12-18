import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  canEnterGrades,
  componentMatchesAssignments,
  draftFromExisting,
  gradeEntryErrorLabel,
  isGradeRowChanged,
  validateGradeRow,
} from "../src/lib/grade-entry.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

/**
 * #185 — grille de saisie des notes : états explicites, barème
 * configuré, correction motivée, enseignant limité à ses affectations
 * actives, navigation gelée en pilote.
 */

test("grade entry roles exclude finance, admissions and attendance agent", () => {
  for (const role of ["teacher", "registrar", "director", "admin"]) {
    assert.equal(canEnterGrades(role), true, role);
  }
  for (const role of ["accountant", "admissions", "attendance_agent", "student"]) {
    assert.equal(canEnterGrades(role), false, role);
  }
});

test("absence, dispense and missing never carry an invented zero", () => {
  for (const gradeState of ["absent", "dispense", "manquante"] as const) {
    const ok = validateGradeRow({
      draft: { gradeState, scoreText: "", correctionReason: "" },
      maxScore: 20,
      existingStatus: null,
    });
    assert.deepEqual(ok, { ok: true, score: null }, gradeState);
    const withScore = validateGradeRow({
      draft: { gradeState, scoreText: "0", correctionReason: "" },
      maxScore: 20,
      existingStatus: null,
    });
    assert.equal(withScore.ok, false, gradeState);
  }
});

test("present scores respect the configured scale, comma decimals accepted", () => {
  assert.deepEqual(
    validateGradeRow({
      draft: { gradeState: "present", scoreText: "12,5", correctionReason: "" },
      maxScore: 20,
      existingStatus: null,
    }),
    { ok: true, score: 12.5 }
  );
  const over = validateGradeRow({
    draft: { gradeState: "present", scoreText: "21", correctionReason: "" },
    maxScore: 20,
    existingStatus: null,
  });
  assert.deepEqual(over, { ok: false, error: "note_hors_bareme" });
  const empty = validateGradeRow({
    draft: { gradeState: "present", scoreText: "", correctionReason: "" },
    maxScore: 20,
    existingStatus: null,
  });
  assert.equal(empty.ok, false);
});

test("correcting a validated or published grade requires a written reason", () => {
  for (const existingStatus of ["validated", "published"]) {
    const refused = validateGradeRow({
      draft: { gradeState: "present", scoreText: "10", correctionReason: "" },
      maxScore: 20,
      existingStatus,
    });
    assert.deepEqual(refused, { ok: false, error: "motif_correction_requis" });
    const accepted = validateGradeRow({
      draft: {
        gradeState: "present",
        scoreText: "10",
        correctionReason: "Erreur de report du jury",
      },
      maxScore: 20,
      existingStatus,
    });
    assert.equal(accepted.ok, true);
  }
});

test("changed detection compares state and score to the recorded grade", () => {
  const existing = {
    score: 12.5,
    gradeState: "present" as const,
    status: "submitted",
    revision: 1,
  };
  assert.equal(isGradeRowChanged(existing, draftFromExisting(existing)), false);
  assert.equal(
    isGradeRowChanged(existing, {
      gradeState: "present",
      scoreText: "13",
      correctionReason: "",
    }),
    true
  );
  assert.equal(
    isGradeRowChanged(existing, {
      gradeState: "absent",
      scoreText: "",
      correctionReason: "",
    }),
    true
  );
  assert.equal(isGradeRowChanged(null, draftFromExisting(null)), false);
  assert.equal(
    isGradeRowChanged(null, {
      gradeState: "manquante",
      scoreText: "",
      correctionReason: "",
    }),
    true
  );
});

test("teacher sees only components of assignments covering the date", () => {
  const assignments = [
    {
      ue_id: "ue-1",
      ec_id: null,
      is_active: true,
      starts_on: "2026-09-01",
      ends_on: "2027-06-30",
      closed_at: null,
    },
    {
      ue_id: "ue-2",
      ec_id: null,
      is_active: true,
      starts_on: "2025-09-01",
      ends_on: "2026-06-30",
      closed_at: null,
    },
    {
      ue_id: null,
      ec_id: "ec-9",
      is_active: false,
      starts_on: null,
      ends_on: null,
      closed_at: null,
    },
  ];
  assert.equal(
    componentMatchesAssignments({ ueId: "ue-1", ecId: null }, assignments, "2026-12-18"),
    true
  );
  assert.equal(
    componentMatchesAssignments({ ueId: "ue-2", ecId: null }, assignments, "2026-12-18"),
    false,
    "expired assignment"
  );
  assert.equal(
    componentMatchesAssignments({ ueId: "ue-3", ecId: "ec-9" }, assignments, "2026-12-18"),
    false,
    "inactive assignment"
  );
  assert.equal(
    componentMatchesAssignments({ ueId: "ue-3", ecId: null }, assignments, "2026-12-18"),
    false,
    "another teacher's UE"
  );
});

test("grades navigation stays frozen in pilot mode, visible after", () => {
  for (const role of ["teacher", "registrar", "director"] as const) {
    const pilot = getSchoolNavigation("ucao", role, true);
    assert.ok(!pilot.some((item) => item.href.endsWith("/grades")), role);
    const after = getSchoolNavigation("ucao", role, false);
    assert.ok(after.some((item) => item.href.endsWith("/grades")), role);
  }
  const accountant = getSchoolNavigation("ucao", "accountant", false);
  assert.ok(!accountant.some((item) => item.href.endsWith("/grades")));
});

test("grades page resolves tenant server-side and grid uses the tenant API", () => {
  assert.ok(existsSync("src/app/[slug]/grades/page.tsx"));
  const page = readFileSync("src/app/[slug]/grades/page.tsx", "utf8");
  assert.match(page, /resolveSchoolAccess/);
  assert.match(page, /canEnterGrades/);
  assert.match(page, /componentMatchesAssignments/);
  assert.match(page, /eq\("school_id", schoolId\)/);
  const grid = readFileSync("src/components/schools/GradeEntryGrid.tsx", "utf8");
  assert.match(grid, /student-grades/);
  assert.match(grid, /Soumettre à validation/);
  assert.match(grid, /Fonctionnalité non déployée/);
  assert.match(gradeEntryErrorLabel("hors_affectation"), /affectations actives/);
});

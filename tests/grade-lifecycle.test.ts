import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assessWeights,
  checkGradeCorrection,
  checkGradeInput,
  checkGradeValidation,
} from "../src/lib/grade-lifecycle.ts";

/**
 * #185 — évaluations, états de note, validation séparée de la saisie,
 * correction motivée, pondérations sans barème inventé.
 */

test("grade bounds follow the configured maximum, zero and max included", () => {
  assert.deepEqual(checkGradeInput({ gradeState: "present", score: 0, maxScore: 20 }), {
    allowed: true,
    score: 0,
  });
  assert.deepEqual(checkGradeInput({ gradeState: "present", score: 20, maxScore: 20 }), {
    allowed: true,
    score: 20,
  });
  assert.deepEqual(checkGradeInput({ gradeState: "present", score: 20.5, maxScore: 20 }), {
    allowed: false,
    error: "note_hors_bareme",
  });
  assert.deepEqual(checkGradeInput({ gradeState: "present", score: -1, maxScore: 20 }), {
    allowed: false,
    error: "note_invalide",
  });
});

test("absence, dispense and missing grade never become an invented zero", () => {
  for (const gradeState of ["absent", "dispense", "manquante"] as const) {
    assert.deepEqual(checkGradeInput({ gradeState, score: undefined, maxScore: 20 }), {
      allowed: true,
      score: null,
    });
    assert.deepEqual(checkGradeInput({ gradeState, score: 0, maxScore: 20 }), {
      allowed: false,
      error: "note_interdite_pour_cet_etat",
    });
  }
});

test("weights must total 100 when fully configured, partial stays incomplete", () => {
  assert.deepEqual(assessWeights([40, 60]), { state: "coherente", total: 100 });
  assert.deepEqual(assessWeights([40, 50]), { state: "incoherente", total: 90 });
  assert.deepEqual(assessWeights([40, null]), { state: "incomplete", total: 40 });
  assert.deepEqual(assessWeights([]), { state: "incoherente", total: 0 });
});

test("only Scolarité/Direction validates a submitted grade", () => {
  assert.equal(checkGradeValidation({ role: "registrar", status: "submitted" }).allowed, true);
  assert.equal(checkGradeValidation({ role: "director", status: "submitted" }).allowed, true);
  assert.deepEqual(checkGradeValidation({ role: "teacher", status: "submitted" }), {
    allowed: false,
    error: "role_non_autorise",
  });
  assert.deepEqual(checkGradeValidation({ role: "registrar", status: "draft" }), {
    allowed: false,
    error: "note_non_soumise",
  });
});

test("correcting a validated or published grade requires a reason", () => {
  assert.equal(checkGradeCorrection({ previousStatus: "draft" }).allowed, true);
  assert.equal(checkGradeCorrection({ previousStatus: null }).allowed, true);
  for (const previousStatus of ["validated", "published"]) {
    assert.deepEqual(checkGradeCorrection({ previousStatus }), {
      allowed: false,
      error: "motif_correction_requis",
    });
    assert.equal(
      checkGradeCorrection({ previousStatus, reason: "Erreur de saisie constatée" }).allowed,
      true
    );
  }
});

test("migration adds grade states, rattrapage and append-only grade journal", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261227000012_grade_states_and_events.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /grade_state in \('present', 'absent', 'dispense', 'manquante'\)/);
  assert.match(sql, /grade_state <> 'present' and score is null/);
  assert.match(sql, /'rattrapage'/);
  assert.match(sql, /create table if not exists public\.student_grade_events/);
  assert.match(sql, /grant select, insert on public\.student_grade_events to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*(update|delete)[^;]*student_grade_events to authenticated/);
});

test("grade entry route enforces assignment and separates submission from validation", () => {
  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-grades/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(route, /hors_affectation/);
  assert.match(route, /assignmentCoversDate/);
  assert.doesNotMatch(route, /validated_by: status === "submitted"/);
});

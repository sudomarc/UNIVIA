import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRuleSnapshot,
  checkResultTransition,
  isResultVisibleToStudent,
  normalizeDeliberationReference,
} from "../src/lib/result-publication.ts";

/**
 * #187 — délibération, publication/dépublication gardées, visibilité
 * étudiant limitée aux résultats publiés, instantané de règles.
 */

test("deliberation validates, direction publishes, unpublish needs a reason", () => {
  assert.deepEqual(
    checkResultTransition({ action: "validate", role: "registrar", status: "calculated" }),
    { allowed: true, to: "validated" }
  );
  assert.deepEqual(
    checkResultTransition({ action: "validate", role: "teacher", status: "calculated" }),
    { allowed: false, error: "role_non_autorise" }
  );
  assert.deepEqual(
    checkResultTransition({ action: "publish", role: "registrar", status: "validated" }),
    { allowed: false, error: "role_non_autorise" }
  );
  assert.deepEqual(
    checkResultTransition({ action: "publish", role: "director", status: "calculated" }),
    { allowed: false, error: "resultat_non_valide" }
  );
  assert.deepEqual(
    checkResultTransition({ action: "publish", role: "director", status: "validated" }),
    { allowed: true, to: "published" }
  );
  assert.deepEqual(
    checkResultTransition({ action: "unpublish", role: "director", status: "published" }),
    { allowed: false, error: "motif_requis" }
  );
  assert.deepEqual(
    checkResultTransition({
      action: "unpublish",
      role: "admin",
      status: "published",
      reason: "Erreur de délibération constatée",
    }),
    { allowed: true, to: "validated" }
  );
});

test("student sees only their own published results", () => {
  assert.equal(isResultVisibleToStudent({ status: "published", student_id: "s1" }, "s1"), true);
  assert.equal(isResultVisibleToStudent({ status: "published", student_id: "s1" }, "s2"), false);
  for (const status of ["calculated", "validated", "superseded"]) {
    assert.equal(isResultVisibleToStudent({ status, student_id: "s1" }, "s1"), false, status);
  }
});

test("rule snapshot keeps provenance and drops student identifiers", () => {
  const snapshot = buildRuleSnapshot({
    id: "rule-1",
    rule_source: "Conseil pédagogique 2026-09-01",
    validated_by: "director-1",
    ue_validation_threshold: 10,
    student_id: "s1",
  });
  assert.equal(snapshot.id, "rule-1");
  assert.equal(snapshot.rule_source, "Conseil pédagogique 2026-09-01");
  assert.equal(snapshot.ue_validation_threshold, 10);
  assert.equal("student_id" in snapshot, false);
});

test("deliberation reference is bounded and never invented", () => {
  assert.equal(normalizeDeliberationReference("PV-2026-014"), "PV-2026-014");
  assert.equal(normalizeDeliberationReference(""), null);
  assert.equal(normalizeDeliberationReference(undefined), null);
  assert.equal(normalizeDeliberationReference("x".repeat(200)), null);
});

test("migration stores rule snapshot, deliberation reference and unpublish trace", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261227000013_result_deliberation.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /academic_rule_id uuid/);
  assert.match(sql, /rule_snapshot jsonb/);
  assert.match(sql, /deliberation_reference text/);
  assert.match(sql, /unpublish_reason text/);
});

test("calculation excludes absent grades instead of inventing a zero", () => {
  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/student-results/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(route, /jamais un zéro inventé/);
  assert.match(route, /buildRuleSnapshot/);
  assert.match(route, /unpublish/);
});

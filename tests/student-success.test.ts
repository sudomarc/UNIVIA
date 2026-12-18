import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  advisingSummary,
  canTransitionIntervention,
  canViewInterventionCase,
  evaluateSignal,
  interventionOverdue,
  validateAdvisingActivation,
  validateSignalRule,
  type SignalRule,
} from "../src/lib/student-success.ts";

/**
 * #460 — accompagnement dormant, signaux explicables et désactivables,
 * aucune décision automatique, visibilité strictement limitée.
 */

const RULE: SignalRule = {
  source: "absences",
  version: 1,
  status: "approved",
  threshold: 5,
  explanation: "Cinq absences ou plus sur la période déclenchent une proposition d'accompagnement.",
  approved_by: "director-1",
};

test("activation requires workshops, role matrix and retention decision", () => {
  const complete = {
    enabled: true,
    workshop_reference: "ATELIER-01",
    role_matrix_reference: "MATRICE-01",
    retention_days: 730,
  };
  assert.equal(validateAdvisingActivation(complete).ok, true);
  assert.equal(
    validateAdvisingActivation({ ...complete, workshop_reference: null }).ok,
    false
  );
  assert.equal(
    validateAdvisingActivation({ ...complete, role_matrix_reference: null }).ok,
    false
  );
  assert.equal(
    validateAdvisingActivation({ ...complete, retention_days: null }).ok,
    false
  );
});

test("signal rules must be explainable, versioned and approved", () => {
  assert.equal(validateSignalRule(RULE).ok, true);
  assert.equal(validateSignalRule({ ...RULE, explanation: "score" }).ok, false);
  assert.equal(validateSignalRule({ ...RULE, approved_by: null }).ok, false);
  assert.equal(validateSignalRule({ ...RULE, threshold: -1 }).ok, false);
});

test("a signal only proposes support, with explainable facts", () => {
  const evaluation = evaluateSignal({
    rule: RULE,
    observed: 7,
    dataReliableAndAuthorized: true,
  });
  assert.equal(evaluation.triggered, true);
  if (evaluation.triggered) {
    assert.equal(evaluation.effect, "accompagnement_uniquement");
    assert.equal(evaluation.facts.observed, 7);
    assert.equal(evaluation.facts.threshold, 5);
    assert.equal(evaluation.ruleVersion, 1);
  }
  // Désactivée, brouillon, données non fiables ou sous le seuil : rien.
  assert.equal(
    evaluateSignal({
      rule: { ...RULE, status: "disabled" },
      observed: 99,
      dataReliableAndAuthorized: true,
    }).triggered,
    false
  );
  assert.equal(
    evaluateSignal({
      rule: { ...RULE, status: "draft", approved_by: null },
      observed: 99,
      dataReliableAndAuthorized: true,
    }).triggered,
    false
  );
  assert.equal(
    evaluateSignal({ rule: RULE, observed: 99, dataReliableAndAuthorized: false })
      .triggered,
    false
  );
  assert.equal(
    evaluateSignal({ rule: RULE, observed: 3, dataReliableAndAuthorized: true })
      .triggered,
    false
  );
  assert.equal(
    evaluateSignal({ rule: RULE, observed: null, dataReliableAndAuthorized: true })
      .triggered,
    false
  );
});

test("case visibility is limited to direction and the assigned advisor", () => {
  assert.equal(
    canViewInterventionCase({ role: "director", advisorUserId: "a1", userId: "d1" }),
    true
  );
  assert.equal(
    canViewInterventionCase({ role: "teacher", advisorUserId: "a1", userId: "a1" }),
    true
  );
  assert.equal(
    canViewInterventionCase({ role: "teacher", advisorUserId: "a1", userId: "t2" }),
    false
  );
  assert.equal(
    canViewInterventionCase({ role: "accountant", advisorUserId: "a1", userId: "c1" }),
    false
  );
});

test("intervention lifecycle, overdue and summary without confidential notes", () => {
  assert.equal(canTransitionIntervention("open", "in_progress"), true);
  assert.equal(canTransitionIntervention("closed", "open"), false);
  assert.equal(
    interventionOverdue({ status: "open", dueOn: "2026-12-01", today: "2026-12-18" }),
    true
  );
  assert.equal(
    interventionOverdue({ status: "closed", dueOn: "2026-12-01", today: "2026-12-18" }),
    false
  );
  assert.deepEqual(
    advisingSummary(
      [
        { status: "open", due_on: "2026-12-01" },
        { status: "in_progress", due_on: null },
        { status: "closed", due_on: "2026-12-01" },
      ],
      "2026-12-18"
    ),
    { open: 2, overdue: 1, closed: 1 }
  );
});

test("migration is dormant, notes separated, history append-only", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000033_student_success_dormant.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /workshop_reference is not null/);
  assert.match(sql, /create table if not exists public\.advising_case_notes/);
  assert.match(
    sql,
    /grant select, insert on public\.advising_case_notes, public\.advising_actions/
  );
  assert.match(sql, /revoke all on public\.advising_settings/);
});

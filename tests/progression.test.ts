import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkProgressionDecision, proposeProgression } from "../src/lib/progression.ts";

/**
 * #189 — progression sans règle LMD supposée : proposition dérivée du
 * résultat validé et de la règle active, décision manuelle motivée.
 */

const RULE = {
  is_active: true,
  min_credits_to_progress: 30,
  allow_repeat_year: true,
  max_repeat_count: 1,
  allow_makeup_exams: true,
};

test("no validated rule or no source result means no automatic proposal", () => {
  assert.equal(
    proposeProgression({ result: null, rule: RULE, repeatCount: 0 }).state,
    "decision_manuelle_requise"
  );
  assert.equal(
    proposeProgression({
      result: { status: "calculated", decision: "admitted", credits_earned: 60 },
      rule: RULE,
      repeatCount: 0,
    }).state,
    "decision_manuelle_requise"
  );
  assert.equal(
    proposeProgression({
      result: { status: "published", decision: "admitted", credits_earned: 60 },
      rule: { ...RULE, is_active: false },
      repeatCount: 0,
    }).state,
    "decision_manuelle_requise"
  );
});

test("admission proposal requires the configured minimum credits", () => {
  assert.deepEqual(
    proposeProgression({
      result: { status: "published", decision: "admitted", credits_earned: 45 },
      rule: RULE,
      repeatCount: 0,
    }),
    {
      state: "proposition",
      outcome: "admitted",
      makeup_eligible: false,
      reasons: ["resultat_valide", "credits_suffisants"],
    }
  );
  const insufficient = proposeProgression({
    result: { status: "published", decision: "admitted", credits_earned: 12 },
    rule: RULE,
    repeatCount: 0,
  });
  assert.equal(insufficient.state, "decision_manuelle_requise");
});

test("repeat proposal respects the configured maximum and makeup eligibility", () => {
  const proposal = proposeProgression({
    result: { status: "validated", decision: "repeating", credits_earned: 10 },
    rule: RULE,
    repeatCount: 0,
  });
  assert.equal(proposal.state, "proposition");
  if (proposal.state === "proposition") {
    assert.equal(proposal.outcome, "repeating");
    assert.equal(proposal.makeup_eligible, true);
  }
  assert.equal(
    proposeProgression({
      result: { status: "validated", decision: "repeating", credits_earned: 10 },
      rule: RULE,
      repeatCount: 1,
    }).state,
    "decision_manuelle_requise"
  );
  assert.equal(
    proposeProgression({
      result: { status: "validated", decision: "repeating", credits_earned: 10 },
      rule: { ...RULE, allow_repeat_year: false },
      repeatCount: 0,
    }).state,
    "decision_manuelle_requise"
  );
});

test("deviating from the proposal is a motivated manual decision", () => {
  const proposal = proposeProgression({
    result: { status: "published", decision: "admitted", credits_earned: 45 },
    rule: RULE,
    repeatCount: 0,
  });
  assert.deepEqual(
    checkProgressionDecision({ outcome: "admitted", proposal }),
    { allowed: true, isManual: false }
  );
  assert.deepEqual(checkProgressionDecision({ outcome: "repeating", proposal }), {
    allowed: false,
    error: "motif_decision_manuelle_requis",
  });
  assert.deepEqual(
    checkProgressionDecision({
      outcome: "repeating",
      proposal,
      reason: "Décision du jury du 2026-12-17",
    }),
    { allowed: true, isManual: true }
  );
});

test("migration traces rule, proposal and manual reason", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261227000014_progression_decisions.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /academic_rule_id uuid/);
  assert.match(sql, /proposal_outcome text/);
  assert.match(sql, /not is_manual or decision_reason is not null/);
});

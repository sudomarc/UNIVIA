import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isScholarshipApplicable,
  parseScholarshipDecision,
  scholarshipAmountForFee,
  scholarshipPeriodsOverlap,
} from "../src/lib/scholarship.ts";

/**
 * #314 — décision Direction seule, application comptabilité exactement
 * une fois, historique non supprimable.
 */

test("decision requires kind, reason and exactly one of percentage/amount", () => {
  const ok = parseScholarshipDecision({
    kind: "exoneration",
    percentage: 100,
    reason: "Decision du conseil",
    valid_from: "2026-09-01",
    valid_to: "2027-06-30",
  });
  assert.equal(ok.ok, true);
  assert.equal(
    parseScholarshipDecision({ kind: "bourse", percentage: 50, amount_gnf: 1000, reason: "Motif valide" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({ kind: "bourse", percentage: 50, reason: "" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({ kind: "reduction", percentage: 101, reason: "Motif valide" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({
      kind: "bourse",
      amount_gnf: 50_000,
      reason: "Motif valide",
      valid_from: "2027-01-01",
      valid_to: "2026-01-01",
    }).ok,
    false
  );
});

test("advantage amount distinguishes initial, advantage and remaining", () => {
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 200_000, percentage: 25, amountGnf: null }),
    { initial_gnf: 200_000, advantage_gnf: 50_000, remaining_gnf: 150_000 }
  );
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 80_000, percentage: null, amountGnf: 100_000 }),
    { initial_gnf: 80_000, advantage_gnf: 80_000, remaining_gnf: 0 }
  );
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 200_000, percentage: 100, amountGnf: null }),
    { initial_gnf: 200_000, advantage_gnf: 200_000, remaining_gnf: 0 }
  );
});

test("applicability respects status and validity period; overlap detected", () => {
  assert.equal(
    isScholarshipApplicable({ status: "active", validFrom: "2026-09-01", validTo: "2027-06-30", onDate: "2026-12-17" }),
    true
  );
  assert.equal(
    isScholarshipApplicable({ status: "revoked", validFrom: null, validTo: null, onDate: "2026-12-17" }),
    false
  );
  assert.equal(
    isScholarshipApplicable({ status: "active", validFrom: null, validTo: "2026-06-30", onDate: "2026-12-17" }),
    false
  );
  assert.equal(
    scholarshipPeriodsOverlap(
      { validFrom: "2026-09-01", validTo: "2027-06-30" },
      { validFrom: "2027-01-01", validTo: null }
    ),
    true
  );
  assert.equal(
    scholarshipPeriodsOverlap(
      { validFrom: "2025-09-01", validTo: "2026-06-30" },
      { validFrom: "2026-09-01", validTo: "2027-06-30" }
    ),
    false
  );
});

test("migration: director-only decisions, accountant-only applications, immutable history", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000004_scholarships_direction.sql",
    "utf8"
  );
  assert.match(
    migration,
    /create policy "director decide scholarships"[\s\S]*current_school_role\(\)\) = 'director'/
  );
  assert.doesNotMatch(migration, /in \('director', 'admin'\)[\s\S]*scholarships/);
  assert.match(migration, /create table if not exists public\.scholarship_applications/);
  assert.match(migration, /unique \(scholarship_id, student_id, fee_id\)/);
  assert.match(migration, /scholarship_decision_not_deletable/);
  assert.match(migration, /scholarship_decision_immutable/);
  assert.match(
    migration,
    /create policy "accountant manage scholarship applications"[\s\S]*= 'accountant'/
  );
});

test("routes refuse non-director decisions and non-accountant applications", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/route.ts",
    "utf8"
  );
  const revoke = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/[id]/revoke/route.ts",
    "utf8"
  );
  const apply = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/[id]/apply/route.ts",
    "utf8"
  );
  assert.match(route, /authorize\(request, context, \["director"\]\)/);
  assert.match(revoke, /access\.role !== "director"/);
  assert.match(apply, /finance_write/);
  assert.match(apply, /avantage_deja_applique/);
});

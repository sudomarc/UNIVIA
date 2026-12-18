import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEMO1_CANDIDATES,
  DEMO1_CATALOGUE,
  DEMO1_CREDIT_LEDGER,
  DEMO1_DORMANT_MODULES,
  DEMO1_FEE_SCALES,
  DEMO1_GRADE_ROWS,
  DEMO1_KPIS,
  DEMO1_PARITY_INITIAL_STATE,
  DEMO1_PENDING_PAYMENTS,
  DEMO1_PLATFORM,
  DEMO1_SCHOLARSHIP_REQUESTS,
  DEMO1_SESSIONS,
  DEMO1_STUDENT_PORTAL,
  demo1CandidateStatus,
  demo1GradeDisplay,
  demo1ParitySummary,
  demo1PendingPaymentStatus,
  demo1ScholarshipStatus,
} from "../src/lib/demo1-parity.ts";

test("parity fixtures cover the merged modules with fictional data only", () => {
  assert.ok(DEMO1_PENDING_PAYMENTS.length >= 3);
  assert.ok(DEMO1_CREDIT_LEDGER.length >= 3);
  assert.ok(DEMO1_FEE_SCALES.every((scale) => scale.version.includes("publiée")));
  assert.ok(DEMO1_SCHOLARSHIP_REQUESTS.length >= 2);
  assert.ok(DEMO1_CATALOGUE.some((program) => program.published));
  assert.ok(DEMO1_CATALOGUE.some((program) => !program.published));
  assert.ok(DEMO1_CANDIDATES.every((candidate) => candidate.reference.startsWith("CAND-DEMO-")));
  assert.ok(DEMO1_SESSIONS.every((session) => session.recurrence.includes("bornées")));
  assert.equal(DEMO1_STUDENT_PORTAL.matricule, "D1-26-001");
  assert.ok(DEMO1_KPIS.every((kpi) => kpi.freshness.length > 0));
  // Plan prices stay explicitly undecided, never invented.
  assert.ok(DEMO1_PLATFORM.plans.every((plan) => plan.price.includes("non décidé")));
});

test("dormant modules are all present and labeled disabled by default in the UI source", () => {
  const ids: string[] = DEMO1_DORMANT_MODULES.map((module) => module.id);
  for (const expected of ["guardian", "multi-campus", "library", "campus-services", "inventory", "career", "advising", "partner-api"]) {
    assert.ok(ids.includes(expected), expected);
  }
  const sections = readFileSync("src/components/demo/Demo1ParitySections.tsx", "utf8");
  assert.ok(sections.includes("Module dormant, désactivé par défaut"));
  assert.ok(sections.includes("Plateforme SaaS (démonstration)"));
  assert.ok(sections.includes("simulation locale"));
});

test("demo parity code performs no network or backend access", () => {
  for (const path of [
    "src/lib/demo1-parity.ts",
    "src/components/demo/Demo1ParitySections.tsx",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.ok(!source.includes("fetch("), path);
    assert.ok(!source.toLowerCase().includes("supabase"), path);
    assert.ok(!source.includes("XMLHttpRequest"), path);
  }
});

test("local simulated decisions drive the displayed statuses", () => {
  const initial = DEMO1_PARITY_INITIAL_STATE;
  assert.equal(demo1PendingPaymentStatus("demo1-pending-001", initial), "En attente de validation");
  assert.equal(
    demo1PendingPaymentStatus("demo1-pending-001", {
      ...initial,
      paymentDecisions: { "demo1-pending-001": "validated" },
    }),
    "Validé (simulation locale)",
  );
  assert.equal(
    demo1PendingPaymentStatus("demo1-pending-001", {
      ...initial,
      paymentDecisions: { "demo1-pending-001": "rejected" },
    }),
    "Rejeté (simulation locale)",
  );
  assert.equal(
    demo1ScholarshipStatus("demo1-scholarship-001", initial),
    "En attente — décision Direction",
  );
  assert.equal(
    demo1ScholarshipStatus("demo1-scholarship-001", {
      ...initial,
      scholarshipDecisions: { "demo1-scholarship-001": "approved" },
    }),
    "Approuvée (simulation locale)",
  );
  assert.ok(demo1CandidateStatus("demo1-candidate-001", initial).includes("complet"));
  assert.ok(
    demo1CandidateStatus("demo1-candidate-001", {
      ...initial,
      candidateDecisions: { "demo1-candidate-001": "admitted" },
    }).includes("simulation locale"),
  );
});

test("a present-without-score grade is never displayed as zero", () => {
  const pendingRow = DEMO1_GRADE_ROWS.find((row) => row.state.includes("en attente"));
  assert.ok(pendingRow);
  const display = demo1GradeDisplay(pendingRow.id, DEMO1_PARITY_INITIAL_STATE);
  assert.ok(display.includes("jamais convertie en zéro"));
  assert.ok(!display.startsWith("0"));
  assert.equal(
    demo1GradeDisplay(pendingRow.id, {
      ...DEMO1_PARITY_INITIAL_STATE,
      gradeEntries: { [pendingRow.id]: "12,5" },
    }),
    "12,5 / 20 (saisie locale simulée)",
  );
});

test("parity summary counts what still waits for a simulated decision", () => {
  const summary = demo1ParitySummary(DEMO1_PARITY_INITIAL_STATE);
  assert.equal(summary.pendingPayments, DEMO1_PENDING_PAYMENTS.length);
  assert.equal(summary.pendingScholarships, DEMO1_SCHOLARSHIP_REQUESTS.length);
  assert.equal(summary.pendingCandidates, DEMO1_CANDIDATES.length);
  assert.equal(summary.dormantModules, DEMO1_DORMANT_MODULES.length);
  const decided = demo1ParitySummary({
    ...DEMO1_PARITY_INITIAL_STATE,
    paymentDecisions: { "demo1-pending-001": "validated" },
  });
  assert.equal(decided.pendingPayments, DEMO1_PENDING_PAYMENTS.length - 1);
});

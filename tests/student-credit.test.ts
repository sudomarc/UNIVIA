import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  allocateStudentCredit,
  creditBalance,
  detectOverpayment,
} from "../src/lib/student-credit.ts";

/**
 * #303 — crédit étudiant : ledger immuable, affectation automatique
 * atomique, priorité obligatoire, reliquat exact, comptabilité seule.
 * Preuves locales pures/statiques ; PostgreSQL éphémère et Production
 * autorisée restent hors preuve.
 */

test("balance is derived from immutable ledger entries", () => {
  assert.equal(
    creditBalance([
      { entry_type: "credit_created", amount_gnf: 50_000 },
      { entry_type: "credit_applied", amount_gnf: 30_000 },
      { entry_type: "correction", amount_gnf: 5_000 },
      { entry_type: "credit_cancelled", amount_gnf: 5_000 },
    ]),
    20_000
  );
  assert.equal(creditBalance([]), 0);
});

test("mandatory fees are served before optional ones, then nearest due date", () => {
  const result = allocateStudentCredit(100_000, [
    { fee_id: "opt", due_gnf: 80_000, mandatory: false, due_date: "2026-12-01" },
    { fee_id: "mand-late", due_gnf: 60_000, mandatory: true, due_date: "2027-02-01" },
    { fee_id: "mand-early", due_gnf: 60_000, mandatory: true, due_date: "2027-01-01" },
  ]);
  assert.deepEqual(
    result.allocations.map((a) => [a.fee_id, a.applied_gnf, a.remaining_due_gnf]),
    [
      ["mand-early", 60_000, 0],
      ["mand-late", 40_000, 20_000],
    ]
  );
  assert.equal(result.total_applied_gnf, 100_000);
  assert.equal(result.remaining_credit_gnf, 0);
});

test("insufficient credit leaves an exact remainder; excess stays as credit", () => {
  const partial = allocateStudentCredit(30_000, [
    { fee_id: "f1", due_gnf: 100_000, mandatory: true },
  ]);
  assert.deepEqual(partial.allocations, [
    { fee_id: "f1", applied_gnf: 30_000, remaining_due_gnf: 70_000 },
  ]);

  const excess = allocateStudentCredit(150_000, [
    { fee_id: "f1", due_gnf: 100_000, mandatory: true },
    { fee_id: "f2", due_gnf: 0, mandatory: true },
  ]);
  assert.equal(excess.total_applied_gnf, 100_000);
  assert.equal(excess.remaining_credit_gnf, 50_000);
});

test("overpayment is detected once, from collected amounts only", () => {
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 250_000, alreadyCreditedGnf: 0 }),
    50_000
  );
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 250_000, alreadyCreditedGnf: 50_000 }),
    0
  );
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 150_000, alreadyCreditedGnf: 0 }),
    0
  );
});

test("migration: immutable ledger, accountant-only, atomic idempotent RPCs", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000001_student_credit_ledger.sql",
    "utf8"
  );
  assert.match(migration, /create table if not exists public\.student_credit_ledger/);
  assert.match(migration, /unique \(school_id, idempotency_key\)/);
  assert.match(migration, /student_credit_ledger_immutable/);
  assert.match(migration, /before update or delete on public\.student_credit_ledger/);
  assert.match(
    migration,
    /create policy "accountant manage student credit ledger"[\s\S]*current_school_role\(\)\) = 'accountant'/
  );
  assert.match(migration, /create or replace function public\.apply_student_credit/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /create or replace function public\.create_student_credit_from_payment/);
  assert.match(migration, /validation_status in \('validated', 'legacy'\)/);
  assert.doesNotMatch(migration, /is_platform_admin/);
});

test("credit routes are accountant-only and validation creates overpayment credit", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/students/[id]/credit/route.ts",
    "utf8"
  );
  const validation = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/[id]/validation/route.ts",
    "utf8"
  );
  assert.match(route, /"student_finance_read"/);
  assert.match(route, /"finance_write"/);
  assert.match(route, /apply_student_credit/);
  assert.match(validation, /create_student_credit_from_payment/);
});

test("accounting UI exposes the ledger to selected students and gates mutations by role", () => {
  const panel = readFileSync("src/components/schools/StudentCreditPanel.tsx", "utf8");
  const workspace = readFileSync(
    "src/components/schools/AccountingWorkspace.tsx",
    "utf8"
  );
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");

  assert.match(workspace, /selectedStudent && studentCreditAvailable/);
  assert.match(panel, /cache: "no-store"/);
  assert.match(panel, /applyKey\.current \?\?= `ui:\$\{studentId\}:\$\{crypto\.randomUUID\(\)\}`/);
  assert.match(panel, /body: JSON\.stringify\(body\)/);
  assert.match(panel, /\{canManage \?/);
  assert.match(panel, /ledger\.expired_pending_gnf > 0/);
  assert.match(page, /canManageStudentCredit=\{roleCanAccess\(access\.role, "finance_write"\)\}/);
});

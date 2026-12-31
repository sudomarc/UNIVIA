import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  allocateStudentCredit,
  creditBalance,
  detectOverpayment,
} from "../src/lib/student-credit.ts";
import { roleCanAccess, type SchoolRole } from "../src/lib/school-permissions.ts";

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

test("latest credit-apply migration treats idempotency keys as exact student-scoped data", () => {
  const migration = readFileSync(
    "supabase/migrations/20270105000200_student_credit_exact_idempotency.sql",
    "utf8"
  );
  assert.match(migration, /v_idempotency_prefix := 'apply:' \|\| p_idempotency_key \|\| ':'/);
  assert.match(migration, /l\.student_id = p_student_id/);
  assert.match(migration, /left\(l\.idempotency_key, char_length\(v_idempotency_prefix\)\) = v_idempotency_prefix/);
  assert.doesNotMatch(migration, /idempotency_key like/i);
});

test("credit API denies ledger reads and writes to every non-accountant role", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/students/[id]/credit/route.ts",
    "utf8"
  );
  const roles: SchoolRole[] = [
    "director",
    "admin",
    "registrar",
    "teacher",
    "admissions",
    "attendance_agent",
  ];

  for (const role of roles) {
    assert.equal(roleCanAccess(role, "student_finance_read"), false, `${role} must not read credit details`);
    assert.equal(roleCanAccess(role, "finance_write"), false, `${role} must not mutate credits`);
  }
  assert.equal(roleCanAccess("accountant", "student_finance_read"), true);
  assert.equal(roleCanAccess("accountant", "finance_write"), true);

  const authorize = route.slice(route.indexOf("async function authorize"), route.indexOf("export async function GET"));
  assert.match(authorize, /roleCanAccess\(auth\.access\.role, capability\)/);
  assert.match(authorize, /permission_finance_requise[\s\S]*status: 403/);

  const getHandler = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(getHandler, /authorize\(request, context, "student_finance_read"\)/);
  assert.ok(getHandler.indexOf("authorize(request") < getHandler.indexOf('.from("student_credit_ledger")'));

  const postHandler = route.slice(route.indexOf("export async function POST"));
  assert.match(postHandler, /authorize\(request, context, "finance_write"\)/);
  assert.ok(postHandler.indexOf("authorize(request") < postHandler.indexOf("request.json()"));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canViewPayslip,
  checkPayrollPeriodTransition,
  computePayrollAmountGnf,
  validatePayRule,
  validateStaffContract,
  type PayRule,
} from "../src/lib/hr-payroll.ts";

/**
 * #436 — contrats historisés, règle de paie approuvée/versionnée
 * obligatoire (deux heures #350 non approuvée), période clôturée
 * immuable, bulletins réservés aux rôles habilités.
 */

const HOURLY_RULE: PayRule = {
  version: 1,
  reference_hours: 1,
  rate_gnf: 50000,
  status: "approved",
  approved_by: "director-1",
  approved_at: "2026-12-01T00:00:00Z",
  decision_reference: null,
};

test("active contracts cannot overlap for the same teacher", () => {
  const existing = [
    {
      teacher_id: "t1",
      starts_on: "2026-09-01",
      ends_on: "2027-06-30",
      status: "active" as const,
    },
  ];
  assert.equal(
    validateStaffContract(
      { teacher_id: "t1", starts_on: "2027-01-01", ends_on: null, status: "active" },
      existing
    ).ok,
    false
  );
  assert.equal(
    validateStaffContract(
      { teacher_id: "t1", starts_on: "2027-07-01", ends_on: null, status: "active" },
      existing
    ).ok,
    true
  );
  assert.equal(
    validateStaffContract(
      { teacher_id: "t2", starts_on: "2026-09-01", ends_on: "2026-08-01", status: "draft" },
      existing
    ).ok,
    false
  );
});

test("two-hour reference requires an explicit traced decision (#350)", () => {
  const twoHour: PayRule = { ...HOURLY_RULE, reference_hours: 2, rate_gnf: 100000 };
  assert.equal(validatePayRule(twoHour).ok, false);
  assert.equal(
    validatePayRule({ ...twoHour, decision_reference: "DEC-2026-12-18" }).ok,
    true
  );
  assert.equal(validatePayRule(HOURLY_RULE).ok, true);
  assert.equal(
    validatePayRule({ ...HOURLY_RULE, approved_by: null }).ok,
    false
  );
});

test("payroll only computes from an approved rule and validated hours", () => {
  const activities = [
    { hours: 10, validated: true },
    { hours: 4, validated: false },
    { hours: 2, validated: true, attendance_status: "absent" as const },
    { hours: 1.5, validated: true },
  ];
  const result = computePayrollAmountGnf(HOURLY_RULE, activities);
  assert.deepEqual(result, { ok: true, total_hours: 11.5, amount_gnf: 575000 });
  assert.equal(
    computePayrollAmountGnf({ ...HOURLY_RULE, status: "draft" }, activities).ok,
    false
  );
});

test("closed payroll period is immutable, validator differs from preparer", () => {
  assert.equal(
    checkPayrollPeriodTransition({
      from: "draft",
      to: "validated",
      actorId: "a1",
      preparedBy: "a1",
      hasSnapshot: false,
    }).allowed,
    false
  );
  assert.equal(
    checkPayrollPeriodTransition({
      from: "draft",
      to: "validated",
      actorId: "a2",
      preparedBy: "a1",
      hasSnapshot: false,
    }).allowed,
    true
  );
  assert.equal(
    checkPayrollPeriodTransition({
      from: "validated",
      to: "closed",
      actorId: "a2",
      preparedBy: "a1",
      hasSnapshot: false,
    }).allowed,
    false
  );
  assert.equal(
    checkPayrollPeriodTransition({
      from: "closed",
      to: "draft",
      actorId: "a2",
      preparedBy: "a1",
      hasSnapshot: true,
    }).allowed,
    false
  );
});

test("payslips are visible to authorized roles and the person only", () => {
  const base = { payslipTeacherId: "t1", authorizedRoles: ["director", "accountant"] };
  assert.equal(canViewPayslip({ ...base, role: "teacher", actorTeacherId: "t1" }), true);
  assert.equal(canViewPayslip({ ...base, role: "teacher", actorTeacherId: "t2" }), false);
  assert.equal(canViewPayslip({ ...base, role: "accountant", actorTeacherId: null }), true);
  assert.equal(canViewPayslip({ ...base, role: "registrar", actorTeacherId: null }), false);
});

test("route restricts roles and migration enforces decision trace", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/hr-payroll/route.ts",
    "utf8"
  );
  assert.match(route, /role_non_habilite/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000026_hr_contracts_payroll.sql",
    "utf8"
  );
  assert.match(sql, /reference_hours = 1/);
  assert.match(sql, /validated_by <> prepared_by/);
  assert.match(sql, /grant select, insert on public\.staff_contract_events/);
});

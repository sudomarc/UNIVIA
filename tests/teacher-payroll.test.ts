import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateTeacherPayroll, isPayrollMonth } from "../src/lib/teacher-payroll.ts";

test("isPayrollMonth accepts only real YYYY-MM values", () => {
  assert.equal(isPayrollMonth("2026-02"), true);
  assert.equal(isPayrollMonth("2026-13"), false);
  assert.equal(isPayrollMonth("2026-2"), false);
});

test("payroll sums only validated activities inside the selected month", () => {
  const rows = calculateTeacherPayroll(
    [{ id: "t1", nom: "Diallo", prenom: "Awa", rate_per_2_hours_gnf: 100000 }],
    [
      { teacher_id: "t1", activity_date: "2026-11-02", hours: 2.5, validated: true },
      { teacher_id: "t1", activity_date: "2026-11-03", hours: "1.25", validated: true },
      { teacher_id: "t1", activity_date: "2026-11-04", hours: 8, validated: false },
      { teacher_id: "t1", activity_date: "2026-12-01", hours: 4, validated: true },
    ],
    "2026-11"
  );

  assert.deepEqual(rows, [{
    teacher_id: "t1",
    teacher_name: "Awa Diallo",
    total_hours: 3.75,
    rate_per_2_hours_gnf: 100000,
    salary_gnf: 187500,
  }]);
});

test("payroll rounds fractional GNF to the nearest integer", () => {
  const rows = calculateTeacherPayroll(
    [{ id: "t1", nom: "Barry", prenom: null, rate_per_2_hours_gnf: 20000 }],
    [{ teacher_id: "t1", activity_date: "2026-11-15", hours: 0.25, validated: true }],
    "2026-11"
  );
  assert.equal(rows[0]?.salary_gnf, 2500);
});

test("payroll excludes absent and cancelled course sessions", () => {
  const rows = calculateTeacherPayroll(
    [{ id: "t1", nom: "Barry", prenom: null, rate_per_2_hours_gnf: 20000 }],
    [
      { teacher_id: "t1", activity_date: "2026-11-02", hours: 2, validated: true, attendance_status: "present" },
      { teacher_id: "t1", activity_date: "2026-11-03", hours: 0, validated: true, attendance_status: "absent" },
      { teacher_id: "t1", activity_date: "2026-11-04", hours: 0, validated: true, attendance_status: "cancelled" },
    ],
    "2026-11"
  );

  assert.equal(rows[0]?.total_hours, 2);
  assert.equal(rows[0]?.salary_gnf, 20000);
});

test("payroll prorates a two-hour tariff and rounds the final GNF amount", () => {
  const rows = calculateTeacherPayroll(
    [{ id: "t1", nom: "Barry", prenom: null, rate_per_2_hours_gnf: 10001 }],
    [{ teacher_id: "t1", activity_date: "2026-11-15", hours: 1.5, validated: true }],
    "2026-11"
  );
  assert.equal(rows[0]?.salary_gnf, 7501);
});

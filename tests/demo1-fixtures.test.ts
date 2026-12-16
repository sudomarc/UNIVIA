import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO1_DATE,
  DEMO1_FINANCE_EXPENSES,
  DEMO1_FINANCE_PAYMENTS,
  DEMO1_FINANCE_SUMMARY,
  DEMO1_INITIAL_ATTENDANCE,
  DEMO1_INITIAL_CLASSES,
  DEMO1_INITIAL_COURSES,
  DEMO1_INITIAL_STATE,
  DEMO1_INITIAL_STUDENTS,
  DEMO1_INITIAL_USERS,
  DEMO1_ROLE_LABELS,
  DEMO1_STORAGE_KEY,
} from "../src/lib/demo1-fixtures.ts";

test("Demo 1 fixtures contain students, classes, courses and role profiles", () => {
  assert.equal(DEMO1_INITIAL_STUDENTS.length, 12);
  assert.equal(DEMO1_INITIAL_CLASSES.length, 4);
  assert.equal(DEMO1_INITIAL_COURSES.length, 8);
  assert.equal(DEMO1_INITIAL_USERS.length, 5);
  assert.equal(DEMO1_INITIAL_ATTENDANCE.length, 12);
});

test("Demo 1 student records only reference local synthetic photos", () => {
  for (const student of DEMO1_INITIAL_STUDENTS) {
    assert.match(student.id, /^demo1-student-/);
    assert.match(student.matricule, /^D1-26-/);
    assert.ok(
      student.photo === "/students/verifycheck-student-boy.png" ||
      student.photo === "/students/verifycheck-student-girl.png",
    );
  }
});

test("Demo 1 user profiles are non-auth identities on the reserved .test domain", () => {
  for (const user of DEMO1_INITIAL_USERS) {
    assert.ok(user.email.endsWith("@demo1.univia.test"));
    assert.equal("password" in user, false);
    assert.ok(user.role in DEMO1_ROLE_LABELS);
  }
});

test("Demo 1 attendance records refer to local students and courses only", () => {
  const studentIds = new Set(DEMO1_INITIAL_STUDENTS.map((student) => student.id));
  const courseIds = new Set(DEMO1_INITIAL_COURSES.map((course) => course.id));
  assert.equal(DEMO1_INITIAL_ATTENDANCE.filter((entry) => entry.status === "present").length, 9);
  assert.equal(DEMO1_INITIAL_ATTENDANCE.filter((entry) => entry.status === "absent").length, 2);
  assert.equal(DEMO1_INITIAL_ATTENDANCE.filter((entry) => entry.status === "pending").length, 1);
  for (const entry of DEMO1_INITIAL_ATTENDANCE) {
    assert.equal(entry.date, DEMO1_DATE);
    assert.ok(studentIds.has(entry.studentId));
    assert.ok(courseIds.has(entry.courseId));
  }
});

test("Demo 1 state is stored under its own browser-only key", () => {
  assert.equal(DEMO1_STORAGE_KEY, "univia-demo1-workspace-v2");
  assert.deepEqual(DEMO1_INITIAL_STATE.students, DEMO1_INITIAL_STUDENTS);
});

test("Demo 1 finance fixtures are synthetic, internally consistent and tenant-local", () => {
  const studentById = new Map(DEMO1_INITIAL_STUDENTS.map((student) => [student.id, student]));
  const paymentTotal = DEMO1_FINANCE_PAYMENTS.reduce((sum, payment) => sum + payment.amountGnf, 0);
  const expenseTotal = DEMO1_FINANCE_EXPENSES.reduce((sum, expense) => sum + expense.amountGnf, 0);

  assert.equal(paymentTotal, DEMO1_FINANCE_SUMMARY.collectedGnf);
  assert.equal(expenseTotal, DEMO1_FINANCE_SUMMARY.expensesGnf);
  assert.equal(DEMO1_FINANCE_SUMMARY.collectedGnf - DEMO1_FINANCE_SUMMARY.expensesGnf, DEMO1_FINANCE_SUMMARY.netGnf);

  for (const payment of DEMO1_FINANCE_PAYMENTS) {
    const student = studentById.get(payment.studentId);
    assert.ok(student);
    assert.equal(payment.studentName, student.firstName + " " + student.lastName);
    assert.equal(payment.matricule, student.matricule);
    assert.match(payment.id, /^demo1-payment-/);
  }
  for (const expense of DEMO1_FINANCE_EXPENSES) {
    assert.match(expense.id, /^demo1-expense-/);
    assert.match(expense.reference, /^DEMO-DEP-/);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STUDENT_HISTORY_TABLES,
  checkStudentHistory,
  evaluateStudentDeletion,
  type StudentHistoryCheckResult,
} from "../src/lib/student-deletion.ts";

const read = (path: string) => readFileSync(path, "utf8");
const tenantRoute = read("src/app/api/schools/[slug]/students/[id]/route.ts");
const legacyRoute = read("src/app/api/students/[id]/route.ts");

const zeroResults = (): StudentHistoryCheckResult[] =>
  STUDENT_HISTORY_TABLES.map((table) => ({ table, count: 0, error: null }));

test("D1: les tables financières et académiques en cascade sont vérifiées", () => {
  for (const table of [
    "payments",
    "installments",
    "student_credit_ledger",
    "scholarship_applications",
    "administrative_enrollments",
    "pedagogical_enrollments",
    "attendance",
    "student_assessment_grades",
    "student_results",
    "official_documents",
  ]) {
    assert.ok(
      (STUDENT_HISTORY_TABLES as readonly string[]).includes(table),
      `table manquante: ${table}`
    );
  }
});

test("D1: aucun historique -> suppression autorisée", () => {
  assert.deepEqual(evaluateStudentDeletion(zeroResults()), { allowed: true });
});

test("D1: un historique financier bloque la suppression", () => {
  const results = zeroResults();
  results[0] = { table: "payments", count: 2, error: null };
  const decision = evaluateStudentDeletion(results);
  assert.equal(decision.allowed, false);
  if (!decision.allowed) {
    assert.equal(decision.reason, "history_exists");
    assert.deepEqual(decision.tables, ["payments"]);
  }
});

test("D1: une erreur de vérification bloque (fail-closed, jamais fail-open)", () => {
  const results = zeroResults();
  results[1] = { table: "installments", count: null, error: { code: "42P01" } };
  const decision = evaluateStudentDeletion(results);
  assert.equal(decision.allowed, false);
  if (!decision.allowed) assert.equal(decision.reason, "history_check_failed");
});

test("D1: un comptage absent sans erreur bloque aussi", () => {
  const results = zeroResults();
  results[2] = { table: "student_credit_ledger", count: null, error: null };
  assert.equal(evaluateStudentDeletion(results).allowed, false);
});

test("D1: checkStudentHistory scope chaque comptage au tenant et à l'étudiant", async () => {
  const calls: Array<[string, string, string]> = [];
  const fakeClient = {
    from(table: string) {
      return {
        select() {
          return {
            eq(column: string, value: string) {
              return {
                eq(column2: string, value2: string) {
                  calls.push([table, `${column}=${value}`, `${column2}=${value2}`]);
                  return Promise.resolve({ count: 0, error: null });
                },
              };
            },
          };
        },
      };
    },
  };
  const results = await checkStudentHistory(
    fakeClient as never,
    "school-1",
    "student-1"
  );
  assert.equal(results.length, STUDENT_HISTORY_TABLES.length);
  for (const [, studentFilter, schoolFilter] of calls) {
    assert.equal(studentFilter, "student_id=student-1");
    assert.equal(schoolFilter, "school_id=school-1");
  }
});

test("D1: la route tenant utilise la garde partagée et refuse en 409/503", () => {
  assert.match(tenantRoute, /checkStudentHistory/);
  assert.match(tenantRoute, /evaluateStudentDeletion/);
  assert.match(tenantRoute, /suppression_historique_interdite/);
  assert.match(tenantRoute, /verification_historique_impossible/);
});

test("D1: la route legacy ne contourne plus la garde (tenant + historique)", () => {
  assert.match(legacyRoute, /checkStudentHistory/);
  assert.match(legacyRoute, /evaluateStudentDeletion/);
  assert.match(legacyRoute, /suppression_historique_interdite/);
  // Le delete legacy doit être scopé au tenant, jamais par id seul.
  assert.doesNotMatch(legacyRoute, /\.delete\(\)\.eq\("id", id\);/);
  assert.match(legacyRoute, /\.delete\(\)\.eq\("id", id\)\.eq\("school_id", schoolId\)/);
  assert.doesNotMatch(legacyRoute, /history_deleted: true/);
});

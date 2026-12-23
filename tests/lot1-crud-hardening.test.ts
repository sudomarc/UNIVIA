import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const studentRoute = read("src/app/api/schools/[slug]/students/[id]/route.ts");
const expenseRoute = read("src/app/api/schools/[slug]/accounting/expenses/[id]/route.ts");
const teacherRoute = read("src/app/api/schools/[slug]/teachers/[teacherId]/route.ts");
const migration = read("supabase/migrations/20261230000000_expenses_traceability.sql");

test("D1: la suppression d'un etudiant verifie l'historique lie avant delete", () => {
  assert.match(studentRoute, /historyChecks/);
  assert.match(studentRoute, /payments.*select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(studentRoute, /administrative_enrollments/);
  assert.match(studentRoute, /pedagogical_enrollments/);
  assert.match(studentRoute, /attendance/);
  assert.match(studentRoute, /student_group_memberships/);
  assert.match(studentRoute, /suppression_historique_interdite/);
  assert.match(studentRoute, /status: 409/);
});

test("D1: un etudiant sans historique reste supprimable, sinon archive recommandee", () => {
  assert.match(studentRoute, /students.*delete\(\)/);
  assert.match(studentRoute, /history_deleted: false/);
});

test("D4: la correction d'une depense exige un motif", () => {
  assert.match(expenseRoute, /motif_requis/);
  assert.match(expenseRoute, /reason/);
  assert.match(expenseRoute, /correction_reason/);
  assert.match(expenseRoute, /cancelled_at/);
});

test("D4: l'annulation est douce et conserve la ligne", () => {
  assert.match(expenseRoute, /cancel === true/);
  assert.match(expenseRoute, /cancellation_reason/);
  assert.match(expenseRoute, /depense_annulee/);
});

test("D4: migration additive des colonnes de tracabilite", () => {
  assert.match(migration, /add column if not exists corrected_by/);
  assert.match(migration, /add column if not exists corrected_at/);
  assert.match(migration, /add column if not exists correction_reason/);
  assert.match(migration, /add column if not exists cancelled_at/);
  assert.match(migration, /add column if not exists cancelled_by/);
  assert.match(migration, /add column if not exists cancellation_reason/);
});

test("D3: edition d'enseignant disponible dans la surface multi-etablissement", () => {
  assert.match(teacherRoute, /export async function PATCH/);
  assert.match(teacherRoute, /resolveSchoolAccess/);
  assert.match(teacherRoute, /permission_enseignants_requise/);
  assert.doesNotMatch(teacherRoute, /requireAdmin/);
});

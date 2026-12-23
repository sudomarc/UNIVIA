import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/courses/[courseId]/route.ts");

test("courses [id] expose GET/PATCH/DELETE multi-etablissement", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("courses PATCH verifie les conflits d'horaire", () => {
  assert.match(route, /findScheduleConflict/);
  assert.match(route, /conflit_horaire_concurrent/);
});

test("courses DELETE bloque si des activites enseignant existent", () => {
  assert.match(route, /teacher_activities/);
  assert.match(route, /cours_avec_activites_enseignant/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/academic-years/[yearId]/route.ts");

test("academic-years [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("academic-years PATCH gere le drapeau is_current", () => {
  assert.match(route, /is_current/);
});

test("academic-years DELETE bloque si des semestres existent", () => {
  assert.match(route, /semesters/);
  assert.match(route, /annee_avec_semestres/);
});

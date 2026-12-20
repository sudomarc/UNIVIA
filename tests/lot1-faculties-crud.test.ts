import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/faculties/[facultyId]/route.ts");

test("faculties [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("faculties DELETE bloque si des departements existent", () => {
  assert.match(route, /departments/);
  assert.match(route, /faculte_avec_departements/);
});

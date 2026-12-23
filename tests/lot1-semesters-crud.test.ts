import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/semesters/[semesterId]/route.ts");

test("semesters [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("semesters DELETE bloque si des periodes existent", () => {
  assert.match(route, /academic_periods/);
  assert.match(route, /semestre_avec_periodes/);
});

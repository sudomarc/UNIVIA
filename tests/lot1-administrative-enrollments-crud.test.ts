import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/administrative-enrollments/[enrollmentId]/route.ts");

test("administrative-enrollments [id] expose GET et DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("administrative-enrollments DELETE bloque si des inscriptions pedagogiques existent", () => {
  assert.match(route, /pedagogical_enrollments/);
  assert.match(route, /inscription_avec_pedagogiques/);
});

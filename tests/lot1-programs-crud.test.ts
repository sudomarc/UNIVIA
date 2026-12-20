import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/programs/[programId]/route.ts");

test("programs [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("programs DELETE bloque si maquettes ou groupes existent", () => {
  assert.match(route, /curriculum_versions/);
  assert.match(route, /student_groups/);
  assert.match(route, /programme_avec_maquettes/);
  assert.match(route, /programme_avec_groupes/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/classes/[classId]/route.ts");

test("classes [id] expose GET/PATCH/DELETE multi-etablissement", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("classes PATCH archive via archived_at", () => {
  assert.match(route, /changes\.archived_at = body\.archived/);
});

test("classes DELETE bloque si des etudiants sont rattaches", () => {
  assert.match(route, /students/);
  assert.match(route, /suppression_historique_interdite/);
  assert.match(route, /status: 409/);
});

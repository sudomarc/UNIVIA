import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/curriculum-versions/[versionId]/route.ts");

test("curriculum-versions [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("curriculum-versions DELETE bloque si des UEs existent", () => {
  assert.match(route, /ues/);
  assert.match(route, /version_avec_ues/);
});

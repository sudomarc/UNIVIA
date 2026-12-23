import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/lmd-levels/[levelId]/route.ts");

test("lmd-levels [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("lmd-levels DELETE bloque si des programmes existent", () => {
  assert.match(route, /programs/);
  assert.match(route, /niveau_lmd_avec_programmes/);
});

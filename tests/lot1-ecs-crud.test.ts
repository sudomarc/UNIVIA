import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/ecs/[ecId]/route.ts");

test("ecs [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("ecs DELETE bloque si des affectations existent", () => {
  assert.match(route, /teaching_assignments/);
  assert.match(route, /ec_avec_affectations/);
});

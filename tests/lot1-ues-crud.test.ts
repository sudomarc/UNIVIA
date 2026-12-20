import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/ues/[ueId]/route.ts");

test("ues [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /resolveSchoolAccess/);
});

test("ues DELETE bloque si des ECs existent", () => {
  assert.match(route, /ecs/);
  assert.match(route, /ue_avec_ecs/);
});

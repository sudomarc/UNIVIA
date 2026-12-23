import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/admissions/programs/[id]/route.ts");

test("admissions programs [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
});

test("admissions programs DELETE bloque si des candidatures existent", () => {
  assert.match(route, /applications/);
  assert.match(route, /programme_avec_candidatures/);
});

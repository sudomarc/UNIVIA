import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/academic-periods/[periodId]/route.ts");

test("academic-periods [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
});

test("academic-periods DELETE bloque si des sous-periodes existent", () => {
  assert.match(route, /parent_period_id/);
  assert.match(route, /periode_avec_sous_periodes/);
});

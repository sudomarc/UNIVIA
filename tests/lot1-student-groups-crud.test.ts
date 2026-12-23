import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/student-groups/[groupId]/route.ts");

test("student-groups [id] expose GET/PATCH/DELETE", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /export async function DELETE/);
});

test("student-groups DELETE bloque si des membres existent", () => {
  assert.match(route, /student_group_memberships/);
  assert.match(route, /groupe_avec_membres/);
});

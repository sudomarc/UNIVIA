import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("candidate application routes use the access JWT for RLS clients", () => {
  const routes = [
    "src/app/api/admissions/candidates/auth/session/route.ts",
    "src/app/api/admissions/candidates/me/applications/route.ts",
    "src/app/api/admissions/candidates/me/applications/[id]/route.ts",
    "src/app/api/admissions/candidates/me/documents/route.ts",
    "src/app/api/admissions/candidates/me/documents/[id]/route.ts",
    "src/app/api/admissions/candidates/me/notifications/route.ts",
  ];

  for (const route of routes) {
    const source = read(route);
    assert.doesNotMatch(source, /createServerSupabase\([^)]*\.id\)/);
  }
});

test("candidate application payloads are bounded objects", () => {
  const collection = read("src/app/api/admissions/candidates/me/applications/route.ts");
  const item = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");

  assert.match(collection, /form_data_invalide/);
  assert.match(collection, /form_data_trop_volumineux/);
  assert.match(collection, /100_000/);
  assert.match(item, /form_data_invalide/);
  assert.match(item, /form_data_trop_volumineux/);
  assert.match(item, /100_000/);
});

test("candidate submission persists form data through the server-side transition", () => {
  const item = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");

  assert.match(item, /submit_candidate_application/);
  assert.match(item, /p_form_data/);
  assert.match(item, /form_data !== undefined/);
  // `submitted_at` is an institutional field: only the database may stamp it.
  assert.doesNotMatch(item, /submitted_at:\s*new Date\(\)\.toISOString\(\)/);
});

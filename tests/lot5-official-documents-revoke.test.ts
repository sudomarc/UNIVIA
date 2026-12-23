import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/official-documents/[id]/revoke/route.ts");

test("revocation exige un motif", () => {
  assert.match(route, /motif_revocation_requis/);
  assert.match(route, /reason/);
});

test("revocation est idempotente (statut valid uniquement)", () => {
  assert.match(route, /\.eq\("status",\s*"valid"\)/);
  assert.match(route, /document_introuvable_ou_deja_revoque/);
});

test("revocation est restreinte a direction/admin", () => {
  assert.match(route, /\["director",\s*"admin"\]/);
});

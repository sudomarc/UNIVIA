import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/admissions/documents/[id]/route.ts");

test("verification de document exige admissions_write", () => {
  assert.match(route, /roleCanAccess\(access\.role,\s*"admissions_write"\)/);
});

test("verification de document valide le statut et le motif de rejet", () => {
  assert.match(route, /STATUSES/);
  assert.match(route, /status === "rejected" && reason\.length < 5/);
});

test("verification de document est scopee au tenant", () => {
  assert.match(route, /applications!inner\(school_id\)/);
  assert.match(route, /applications\.school_id/);
});

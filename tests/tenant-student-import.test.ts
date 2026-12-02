import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/app/api/schools/[slug]/students/import/route.ts", "utf8");
const ui = readFileSync("src/components/schools/StudentImport.tsx", "utf8");
const page = readFileSync("src/app/[slug]/students/page.tsx", "utf8");

test("tenant student import resolves membership and checks academic_write", () => {
  assert.match(source, /resolveSchoolAccess/);
  assert.match(source, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
});

test("preview mode validates without inserting", () => {
  assert.match(source, /body\.mode === "preview"/);
  assert.match(source, /preview:\s*true/);
  assert.match(source, /\.insert\(normalized\)/);
});

test("class and existing-student checks are constrained to the authenticated tenant", () => {
  assert.equal((source.match(/\.eq\("school_id", access\.school\.id\)/g) || []).length, 1);
  assert.match(source, /\.eq\("is_demo", access\.school\.is_demo\)/);
});

test("tenant and demo flags are derived from server context, not request fields", () => {
  assert.match(source, /school_id:\s*access\.school\.id/);
  assert.match(source, /is_demo:\s*access\.school\.is_demo/);
  assert.doesNotMatch(source, /body\.(school_id|is_demo|demo)/);
});

test("import has a bounded batch size and delegates identifiers to the database", () => {
  assert.match(source, /MAX_ROWS\\s*=\\s*500/);
  assert.match(source, /sourceRows\\.set/);
  assert.doesNotMatch(source, /code_qr/);
  assert.doesNotMatch(ui, /row\\.code_qr/);
  assert.match(source, /matricules:/);
});

test("tenant student page uses the new import interface, not the legacy dashboard API", () => {
  assert.match(page, /<StudentImport/);
  assert.match(ui, /\/students\/import/);
  assert.doesNotMatch(ui, /\/api\/students\/import/);
});

test("CSV UI requires server preview before an explicit confirmation", () => {
  assert.match(ui, /mode:\s*"preview"/);
  assert.match(ui, /Confirmer l’import/);
  assert.match(ui, /accept="\.csv,text\/csv"/);
  assert.match(ui, /rapport-import-eleves\.csv/);
  assert.match(ui, /rapport-erreurs-import-eleves\.csv/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("tenant scan endpoints resolve membership from the requested school slug", () => {
  const context = read("src/app/api/schools/[slug]/scan/context/route.ts");
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  const dashboard = read("src/app/api/schools/[slug]/scan/dashboard/route.ts");

  for (const source of [context, scan, dashboard]) {
    assert.match(source, /resolveSchoolAccess/);
    assert.match(source, /access\.school\.id/);
    assert.match(source, /access\.school\.is_demo/);
  }
});

test("tenant QR writes include the authenticated school, actor and scan source", () => {
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  assert.match(scan, /school_id:\s*access\.school\.id/);
  assert.match(scan, /updated_by:\s*access\.userId/);
  assert.match(scan, /source:\s*"scan"/);
  assert.match(scan, /selectCourse/);
  assert.match(scan, /teacher_id/);
  assert.match(scan, /error:\s*"doublon"/);
});

test("tenant scanner context rejects roles outside academic operations", () => {
  const context = read("src/app/api/schools/[slug]/scan/context/route.ts");
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  assert.match(context, /dev.*director.*admin.*registrar.*teacher/);
  assert.match(scan, /ROLES\.has\(access\.role\)/);
  assert.match(scan, /\.eq\("teacher_id", access\.teacherId!\)/);
});

test("PWA scanner resolves account context before tenant operations and fails closed", () => {
  const client = read("public/scanner/lib/api.js");
  assert.match(client, /\/api\/auth\/context/);
  assert.match(client, /\/api\/schools\//);
  assert.match(client, /tenant_context_unavailable/);
  assert.match(client, /return null/);
});

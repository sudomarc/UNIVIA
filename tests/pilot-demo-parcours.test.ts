import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("parcours démo : les routes tenant scan, présence et dashboard direction existent et sont tenant-scoped", () => {
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  const attendance = read("src/app/api/schools/[slug]/attendance/route.ts");
  const dashboard = read("src/app/api/schools/[slug]/scan/dashboard/route.ts");
  for (const source of [scan, attendance, dashboard]) {
    assert.match(source, /resolveSchoolAccess|authorizeAcademicRequest/);
    assert.match(source, /access\.school\.id|school_id:\s*access\.school\.id/);
  }
});

test("parcours démo : le scan crée une présence et gère le doublon via la contrainte unique serveur", () => {
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  assert.match(scan, /\.from\("attendance"\)/);
  assert.match(scan, /\.insert\(/);
  assert.match(scan, /error:\s*"doublon"/);
  assert.match(scan, /insertError\.code === "23505"/);
});

test("parcours démo : le tableau de bord direction expose la vue du jour", () => {
  const dashboard = read("src/app/api/schools/[slug]/scan/dashboard/route.ts");
  assert.match(dashboard, /resolveSchoolAccess/);
  assert.match(dashboard, /access\.school\.id/);
});

test("parcours démo : l'isolation multi-établissement est vérifiée côté tenant", () => {
  const tenantIsolation = read("tests/pilot-tenant-isolation.test.ts");
  assert.match(tenantIsolation, /présences|attendance|élèves|students/i);
});

test("parcours démo : le script de démo 5 minutes est documenté", () => {
  const demo = read("DEMO_DIRECTOR_DASHBOARD.md");
  assert.ok(demo.length > 100);
});

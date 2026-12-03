/**
 * Garde-fous statiques du cloisonnement serveur des routes legacy `/api/*`.
 *
 * Ces tests lisent le code source des handlers (pattern déjà utilisé par
 * `legacy-finance-authorization.test.ts`) et vérifient que chaque route derive
 * le tenant de la session authentifiée et filtre ses requêtes par `school_id`.
 * Ils n'exécutent ni base ni réseau : le cloisonnement effectif relève des
 * politiques RLS et des tests PostgreSQL dédiés.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const TENANT_GUARD = /const schoolId = auth\.user\.schoolId;\s*\n\s*if \(!schoolId\) \{\s*\n\s*return NextResponse\.json\(\{ error: "contexte_etablissement_requis" \}, \{ status: 400 \}\);/;

const handlers = {
  attendanceExport: "src/app/api/attendance/export/route.ts",
  studentsImport: "src/app/api/students/import/route.ts",
  fraisPost: "src/app/api/scolarite/frais/route.ts",
  studentsDelete: "src/app/api/students/[id]/route.ts",
  activity: "src/app/api/activity/route.ts",
  cartesQr: "src/app/api/cartes/qr/route.ts",
  teacherPayroll: "src/app/api/teachers/payroll/route.ts",
  teacherActivities: "src/app/api/teachers/[id]/activities/route.ts",
  teacherActivityValidation: "src/app/api/teachers/activities/[id]/route.ts",
};

test("les routes legacy de données scolaires exigent un contexte établissement serveur", () => {
  for (const [name, path] of Object.entries(handlers)) {
    const source = readFileSync(path, "utf8");
    assert.match(source, TENANT_GUARD, `${name} doit dériver schoolId de la session authentifiée`);
    assert.doesNotMatch(
      source,
      /const schoolId = (?:body|payload|params)[\s\S]*?;/,
      `${name} ne doit jamais dériver schoolId d'une entrée client`
    );
  }
});

test("l'export CSV des présences est filtré par tenant", () => {
  const source = readFileSync(handlers.attendanceExport, "utf8");
  assert.match(source, /from\("attendance"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
});

test("l'import d'élèves valide et écrit dans le tenant authentifié", () => {
  const source = readFileSync(handlers.studentsImport, "utf8");
  assert.match(source, /from\("classes"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
  assert.match(source, /from\("students"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
  assert.match(source, /rows\.push\(\{ school_id: schoolId,/);
  assert.match(source, /from\("students"\)\.insert\(rows\)/);
});

test("la création de frais legacy scope la classe et insère dans le tenant", () => {
  const source = readFileSync(handlers.fraisPost, "utf8");
  assert.match(source, /from\("classes"\)[\s\S]*?\.eq\("id", body\.classe_id\)\s*\n\s*\.eq\("school_id", schoolId\)/);
  assert.match(source, /from\("fees"\)\s*\n\s*\.insert\(\{\s*\n\s*school_id: schoolId,/);
});

test("la suppression d'élève legacy est bornée au tenant", () => {
  const source = readFileSync(handlers.studentsDelete, "utf8");
  assert.match(source, /from\("students"\)\.delete\(\)\.eq\("id", id\)\.eq\("school_id", schoolId\)/);
});

test("le fil d'activité legacy liste uniquement l'audit du tenant", () => {
  const source = readFileSync(handlers.activity, "utf8");
  assert.match(source, /from\("audit_logs"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
});

test("le rendu QR legacy vérifie que le code appartient à un élève du tenant", () => {
  const source = readFileSync(handlers.cartesQr, "utf8");
  assert.match(
    source,
    /from\("students"\)[\s\S]*?\.eq\("school_id", schoolId\)[\s\S]*?\.eq\("code_qr", code\)[\s\S]*?\.is\("archived_at", null\)/
  );
  assert.match(source, /if \(!student\) return NextResponse\.json\(\{ error: "eleve_introuvable" \}, \{ status: 404 \}\);/);
});

test("les routes de paie et d'activités enseignants scopent lectures et écritures", () => {
  const payroll = readFileSync(handlers.teacherPayroll, "utf8");
  assert.match(payroll, /let courseQuery = supabase\.from\("courses"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
  assert.match(payroll, /let activityQuery = supabase\.from\("teacher_activities"\)[\s\S]*?\.eq\("school_id", schoolId\)/);
  assert.match(payroll, /from\("teacher_payrolls"\)\.insert\(rows\.map\(\(row\) => \(\{\s*\n\s*school_id: schoolId,/);

  const activities = readFileSync(handlers.teacherActivities, "utf8");
  assert.match(activities, /from\("teacher_activities"\)\s*\n\s*\.select\([\s\S]*?\.eq\("school_id", schoolId\)\s*\n\s*\.eq\("teacher_id", id\)/);
  assert.match(activities, /from\("teacher_activities"\)\.insert\(\{\s*\n\s*school_id: schoolId,/);
  assert.match(activities, /from\("teacher_payrolls"\)\s*\n\s*\.select\("id"\)\.eq\("teacher_id", id\)\.eq\("school_id", schoolId\)/);

  const validation = readFileSync(handlers.teacherActivityValidation, "utf8");
  assert.match(validation, /from\("teacher_activities"\)\.update\([\s\S]*?\.eq\("id", id\)\.eq\("school_id", schoolId\)\.eq\("validated", false\)/);
  assert.match(validation, /from\("teacher_payrolls"\)\s*\n\s*\.select\("id"\)\.eq\("teacher_id", activity\.teacher_id\)\.eq\("school_id", schoolId\)/);
});

test("les mutations legacy sensibles appliquent une limite de débit", () => {
  const rateLimited: Array<[string, string[]]> = [
    ["src/app/api/courses/[id]/route.ts", ["api:courses:update", "api:courses:delete"]],
    ["src/app/api/students/[id]/route.ts", ["api:students:update", "api:students:delete"]],
    ["src/app/api/teachers/[id]/route.ts", ["api:teachers:update"]],
    ["src/app/api/students/import/route.ts", ["api:students:import"]],
  ];
  for (const [path, prefixes] of rateLimited) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /applyRateLimit\(/, `${path} doit appliquer une limite de débit`);
    for (const prefix of prefixes) {
      assert.match(source, new RegExp(`keyPrefix: "${prefix}"`), `${path} doit limiter ${prefix}`);
    }
  }
});

test("les routes plateforme portent le JWT DEV vérifié, jamais un client anonyme", () => {
  for (const path of [
    "src/app/api/platform/plans/route.ts",
    "src/app/api/platform/plans/[planId]/route.ts",
    "src/app/api/platform/plans/[planId]/modules/route.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /createServerSupabase\(\)/, `${path} ne doit pas créer de client sans jeton`);
    assert.doesNotMatch(
      source,
      /createServerSupabase\(auth\.access\.session\?\.access_token \?\? ""\)/,
      `${path} ne doit pas rétrograder la session en client anonyme`
    );
    assert.match(source, /createServerSupabase\(auth\.access\.session\?\.access_token \?\? accessToken\)/);
    // Les imports doivent rester en tête de fichier (pas d'import en milieu de module).
    const lastImportLine = source.split("\n").findLastIndex((line) => line.startsWith("import "));
    const firstExportLine = source.split("\n").findIndex((line) => line.startsWith("export async function"));
    assert.ok(lastImportLine < firstExportLine, `${path} doit déclarer tous ses imports avant les handlers`);
  }
});
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

// Régression revue 2026-12-29 : la page paie enseignant (PR #631) appelait
// GET/POST /teachers/payroll qui n'existaient pas (404), le scan vérifiait
// des rôles français inexistants (403 systématique), sélectionnait une
// colonne teachers.code_qr inexistante et insérait une activité violant
// les contraintes teacher_activities. La modale de scan était ouverte en
// permanence. Ces assertions verrouillent la cohérence UI <-> API <-> schéma.

const workspace = readFileSync("src/components/schools/TeacherPayrollWorkspace.tsx", "utf8");
const page = readFileSync("src/app/[slug]/teachers/payroll/page.tsx", "utf8");
const scan = readFileSync("src/app/api/schools/[slug]/teachers/payroll/scan/route.ts", "utf8");
const legacy = readFileSync("src/app/api/teachers/payroll/route.ts", "utf8");

test("tenant payroll route exists for the workspace GET/POST base", () => {
  assert.match(workspace, /\/teachers\/payroll`/);
  assert.equal(
    existsSync("src/app/api/schools/[slug]/teachers/payroll/route.ts"),
    true,
    "GET/POST /api/schools/[slug]/teachers/payroll must exist (workspace calls it)"
  );
  const route = readFileSync("src/app/api/schools/[slug]/teachers/payroll/route.ts", "utf8");
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
  // Finances restreintes par rôle, tenant borné côté serveur.
  assert.match(route, /"director", "admin", "accountant"/);
  assert.match(route, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(route, /school_id: access\.school\.id/);
  assert.doesNotMatch(route, /body\.school_id|searchParams\.get\("school_id"\)/);
});

test("payroll page is finance-gated, not academic-gated", () => {
  assert.match(page, /roleCanAccess\(access\.role, "finance_read"\)/);
  assert.doesNotMatch(page, /roleCanAccess\(access\.role, "academic_write"\)/);
});

test("scan route uses real SchoolRole values and existing columns", () => {
  assert.doesNotMatch(scan, /"direction"|"administration"/);
  assert.match(scan, /\["director", "admin"\]/);
  // teachers n'a pas de colonne code_qr ; pas d'interpolation PostgREST .or()
  assert.doesNotMatch(scan, /select\("[^"]*code_qr/);
  assert.doesNotMatch(scan, /\.or\(/);
  assert.match(scan, /UUID_PATTERN\.test\(scanCode\)/);
  assert.match(scan, /\.eq\("school_id", access\.school\.id\)/);
});

test("scan insert respects teacher_activities constraints", () => {
  // subject NOT NULL, validated=true exige validated_at, pas d'upsert sur
  // un conflit (teacher_id, activity_date) sans index unique.
  assert.match(scan, /subject: SCAN_SUBJECT/);
  assert.match(scan, /validated_at: now/);
  assert.doesNotMatch(scan, /\.upsert\(/);
  // Date calendaire réelle, jamais future.
  assert.match(scan, /isIsoDate\(activityDate\)/);
});

test("scan modal is not permanently open", () => {
  assert.doesNotMatch(workspace, /isOpen=\{true\}/);
  assert.match(workspace, /isOpen=\{scanOpen\}/);
  // Fermeture gardée pendant l'envoi (busy), jamais permanente.
  assert.match(workspace, /onClose=\{\(\) => \{ if \(!busy\) setScanOpen\(false\); \}\}/);
});

test("legacy payroll finalize writes the tenant school_id", () => {
  assert.match(legacy, /school_id: schoolId,\n\s+teacher_id: row\.teacher_id/);
});

test("workspace does not call the teachers list the accountant cannot read", () => {
  // GET /teachers est director/admin/registrar : la comptabilité, admise
  // sur la paie, recevait 403. La fiche dérive des lignes de paie.
  assert.doesNotMatch(workspace, /\/teachers\?/);
  assert.match(workspace, /finalized \|\| month >= today\.slice\(0, 7\)/);
});

test("workspace shows honest payroll status and French errors", () => {
  assert.match(workspace, /finalized \? "Finalisée"/);
  assert.match(workspace, /Aucune heure validée/);
  assert.match(workspace, /ERROR_LABELS\[code\]/);
  assert.doesNotMatch(workspace, /totalPayroll > 1 \? "s"/);
});

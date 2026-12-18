import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const structure = readFileSync("supabase/migrations/20261213000000_academic_structure_generic.sql", "utf8");
const qr = readFileSync("supabase/migrations/20261213000100_student_qr_scan_audit.sql", "utf8");
const cycles = readFileSync("src/app/api/schools/[slug]/academic-cycles/route.ts", "utf8");
const levels = readFileSync("src/app/api/schools/[slug]/academic-levels/route.ts", "utf8");
const periods = readFileSync("src/app/api/schools/[slug]/academic-periods/route.ts", "utf8");
const groups = readFileSync("src/app/api/schools/[slug]/student-groups/route.ts", "utf8");
const memberships = readFileSync("src/app/api/schools/[slug]/student-group-memberships/route.ts", "utf8");
const assignments = readFileSync("src/app/api/schools/[slug]/teaching-assignments/route.ts", "utf8");
const paths = readFileSync("src/app/api/schools/[slug]/student-academic-paths/route.ts", "utf8");
const progressions = readFileSync("src/app/api/schools/[slug]/student-progressions/route.ts", "utf8");
const components = readFileSync("src/app/api/schools/[slug]/assessment-components/route.ts", "utf8");
const results = readFileSync("src/app/api/schools/[slug]/student-results/route.ts", "utf8");
const grades = readFileSync("src/app/api/schools/[slug]/student-grades/route.ts", "utf8");
const verifyQr = readFileSync("src/app/api/schools/[slug]/students/verify-qr/route.ts", "utf8");
const backfill = readFileSync("src/app/api/schools/[slug]/students/matricules/route.ts", "utf8");
const scanRoute = readFileSync("src/app/api/schools/[slug]/scan/route.ts", "utf8");
const programs = readFileSync("src/app/api/schools/[slug]/programs/route.ts", "utf8");

const NEW_ROUTES: Array<[string, string]> = [
  ["academic-cycles", cycles],
  ["academic-levels", levels],
  ["academic-periods", periods],
  ["student-groups", groups],
  ["student-group-memberships", memberships],
  ["teaching-assignments", assignments],
  ["student-academic-paths", paths],
  ["student-progressions", progressions],
  ["assessment-components", components],
  ["student-results", results],
  ["student-grades", grades],
  ["verify-qr", verifyQr],
  ["matricules", backfill],
];

test("the migration classifies programs and relaxes LMD-only fields instead of defaulting to LMD", () => {
  assert.match(structure, /add column if not exists structure_model text/);
  assert.match(structure, /set structure_model = 'lmd'\s+where structure_model is null and lmd_level_id is not null/i);
  assert.match(structure, /set structure_model = 'custom'\s+where structure_model is null/i);
  assert.match(structure, /alter column structure_model set not null/);
  assert.match(structure, /programs_structure_model_check/);
  assert.match(structure, /alter column lmd_level_id drop not null/);
  assert.match(structure, /alter column standard_duration_semesters drop not null/);
  assert.match(structure, /alter column total_credits drop not null/);
  assert.match(structure, /alter table public\.curriculum_versions alter column total_credits drop not null/);
});

test("generic periods, groups, paths and results are tenant-scoped composite references", () => {
  for (const table of [
    "academic_cycles",
    "academic_levels",
    "academic_periods",
    "student_groups",
    "student_group_memberships",
    "teaching_assignments",
    "student_academic_paths",
    "student_progressions",
    "assessment_components",
    "student_assessment_grades",
    "student_results",
    "student_result_changes",
  ]) {
    assert.match(structure, new RegExp(`create table if not exists public\\.${table}\\b`));
    assert.match(structure, new RegExp(`alter table public\\.${table} enable row level security`));
  }

  for (const column of [
    "academic_levels_cycle_school_fk",
    "academic_levels_program_school_fk",
    "academic_periods_year_school_fk",
    "teaching_assignments_teacher_school_fk",
    "student_results_admin_school_fk",
    "student_progressions_path_school_fk",
  ]) {
    assert.ok(structure.includes(column), `missing composite tenancy constraint ${column}`);
  }
});

test("academic periods and teaching units are not tied to semesters only", () => {
  assert.match(structure, /add column if not exists academic_period_id uuid/);
  assert.match(structure, /period_type text not null check \(period_type in \('semester', 'trimester', 'term', 'year', 'custom'\)\)/);
  assert.match(structure, /ues_period_reference_check/);
  assert.match(structure, /alter table public\.ues alter column credits drop not null/);
  assert.match(structure, /ues_code_check check \(length\(btrim\(code\)\) between 1 and 40\)/);
});

test("published results require a recorded reason and are historized", () => {
  assert.match(structure, /univia\.result_change_reason/);
  assert.match(structure, /published result modifications require an explicit reason/);
  assert.match(structure, /insert into public\.student_result_changes/);
  assert.match(structure, /create or replace function public\.modify_published_student_result/);
  assert.match(structure, /revoke insert, update, delete on public\.student_result_changes from authenticated/);
});

test("matricule backfill is gated, auditable and never reuses a number", () => {
  assert.match(qr, /create table if not exists public\.student_matricule_assignments/);
  assert.match(qr, /source in \('creation', 'backfill', 'migration'\)/);
  assert.match(qr, /univia\.matricule_backfill/);
  assert.match(qr, /create or replace function private\.backfill_student_matricules/);
  assert.match(qr, /old\.matricule is null/);
  assert.match(qr, /current_setting\('univia\.matricule_backfill', true\) = 'on'/);
});

test("counter locking and tenant-unique history protect matricule assignment", () => {
  assert.match(qr, /select next_value into v_next[\s\S]*?for update/);
  assert.match(
    qr,
    /insert into public\.student_matricule_counters[\s\S]*?next_value - 1 into v_number/,
  );
  assert.match(qr, /unique \(school_id, matricule\)/);
});

test("QR scan journaling stores digests only and rejects cross-tenant writes", () => {
  assert.match(qr, /create table if not exists public\.student_qr_scan_log/);
  assert.match(qr, /outcome in \('valid', 'invalid', 'revoked', 'archived', 'wrong_tenant'\)/);
  assert.match(qr, /md5\(coalesce\(p_token/);
  assert.match(qr, /cross-tenant scan logging is forbidden/);
  assert.match(qr, /private\.is_student_qr_revoked/);
  assert.match(verifyQr, /log\("revoked", "qr_revoque", null\)/);
  assert.match(verifyQr, /valid: false, error: "qr_revoque"/);
  assert.match(scanRoute, /journalScan\(revoked \? "revoked" : "invalid"/);
});

test("program creation validates the selected model instead of imposing LMD everywhere", () => {
  assert.match(programs, /validateProgramStructure/);
  assert.match(programs, /structure_model: structure\.model/);
  assert.doesNotMatch(programs, /lmd_level_id:\s*lmd_level_id,/);
  assert.doesNotMatch(programs, /standard_duration_semesters = typeof body\.standard_duration_semesters === "number" \? body\.standard_duration_semesters : 6/);
});

test("student results keep calculation, validation and publication separate", () => {
  assert.match(results, /isAcademicRuleComplete/);
  assert.match(results, /status: "calculated"/);
  assert.match(results, /resultat_publie_verrouille/);
  assert.match(results, /status: "published"/);
  assert.match(results, /published_by: access\.userId/);
  assert.match(results, /modify_published_student_result/);
  // La garde de publication vit dans la lib testée (#187).
  assert.match(results, /checkResultTransition/);
});

test("grade revisions are superseded instead of overwritten and published results are locked", () => {
  assert.match(grades, /revision: \(latest\?\.revision \?\? 0\) \+ 1,/);
  assert.match(grades, /status: "superseded"/);
  assert.match(grades, /resultat_publie_verrouille/);
  assert.match(grades, /supersedes_id: latest\?\.id \?\? null,/);
});

test("all new academic API routes resolve the tenant from the session", () => {
  for (const [name, source] of NEW_ROUTES) {
    assert.match(source, /authorizeAcademicRequest\(/, `${name} must resolve tenant access`);
    assert.doesNotMatch(source, /body\.school_id|body\["school_id"\],/, `${name} must not trust a school id from the body`);
    assert.match(source, /access\.school\.id/, `${name} must scope queries by tenant`);
    assert.match(source, /applyRateLimit\(/, `${name} must be rate limited`);
  }
});

test("matricule backfill is an explicit director/admin operation", () => {
  assert.match(backfill, /access\.role !== "director" && access\.role !== "admin"/);
  assert.match(backfill, /backfill_student_matricules/);
  assert.match(backfill, /dry_run !== false/);
});
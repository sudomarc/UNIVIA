import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261202130000_academic_rules_program_scope.sql", "utf8");
const route = readFileSync("src/app/api/schools/[slug]/academic-rules/route.ts", "utf8");
const ui = readFileSync("src/components/schools/AcademicStructureWorkspace.tsx", "utf8");

test("academic rules are scoped to a program, a curriculum version, and an academic year", () => {
  assert.match(migration, /add column program_id uuid/);
  assert.match(migration, /add column curriculum_version_id uuid/);
  assert.match(migration, /academic_rules_program_version_year_unique/);
  assert.match(migration, /academic_rules_version_program_fk/);
  assert.match(migration, /academic_rules_year_school_fk/);
});

test("new rules remain inactive and validation metadata is not writable by authenticated clients", () => {
  assert.match(migration, /is_active boolean not null default false/);
  assert.match(migration, /academic_rules_active_requires_validation_check/);
  assert.match(migration, /academic_rules_complete_values_check/);
  assert.match(migration, /require_program_scoped_academic_rule/);
  assert.match(migration, /revoke insert, update, delete on public\.academic_rules from authenticated/);
  assert.match(migration, /grant insert \([\s\S]*grade_submission_deadline_days/);
  assert.match(route, /is_active/);
  assert.doesNotMatch(route, /is_active:\s*true/);
});

test("academic rule API requires explicit values and verifies tenant/program/version ownership", () => {
  assert.match(route, /booleanFields\.some/);
  assert.match(route, /numberFields\.some/);
  assert.match(route, /configuration_academique_incomplete/);
  assert.match(route, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(route, /\.eq\("program_id", program_id\)/);
  assert.match(route, /\.eq\("academic_year_id", academic_year_id\)/);
  assert.doesNotMatch(route, /: 10\.0|: 12\.0|: 30|: 15/);
});

test("academic rules UI has no preselected institutional defaults and labels drafts inactive", () => {
  assert.match(ui, /allow_credit_compensation: null/);
  assert.match(ui, /compensation_threshold: ""/);
  assert.match(ui, /value=\{ruleValues\[key\] === null \? ""/);
  assert.match(ui, /Brouillon — en attente de validation officielle/);
  assert.match(ui, /program_id: programId/);
  assert.match(ui, /curriculum_version_id: versionId/);
});

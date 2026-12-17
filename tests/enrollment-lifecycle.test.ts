import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canAttachPedagogicalEnrollment,
  checkEnrollmentTransition,
  isTerminalEnrollmentStatus,
} from "../src/lib/enrollment-lifecycle.ts";
import { generateLMDFixtures } from "./fixtures/lmd-fixtures.ts";

/**
 * #171 — inscriptions administratives/pédagogiques distinctes et
 * historisées, règles versionnées déjà en place, fixtures deux tenants.
 */

test("canonical workflow draft → pending → validated → suspended → closed", () => {
  const role = "registrar";
  assert.equal(checkEnrollmentTransition({ role, from: "draft", to: "pending" }).allowed, true);
  assert.equal(checkEnrollmentTransition({ role, from: "pending", to: "validated" }).allowed, true);
  assert.equal(
    checkEnrollmentTransition({ role, from: "validated", to: "suspended", reason: "Dossier incomplet" }).allowed,
    true
  );
  assert.equal(checkEnrollmentTransition({ role, from: "suspended", to: "validated" }).allowed, true);
  assert.equal(
    checkEnrollmentTransition({ role, from: "validated", to: "closed", reason: "Année terminée" }).allowed,
    true
  );
});

test("skipping validation or leaving a terminal status is refused", () => {
  assert.deepEqual(
    checkEnrollmentTransition({ role: "director", from: "draft", to: "validated" }),
    { allowed: false, error: "transition_interdite" }
  );
  for (const terminal of ["closed", "graduated", "withdrawn"] as const) {
    assert.equal(isTerminalEnrollmentStatus(terminal), true);
    assert.equal(
      checkEnrollmentTransition({ role: "director", from: terminal, to: "pending" }).allowed,
      false
    );
  }
});

test("financial and candidate-side roles never transition enrollments", () => {
  for (const role of ["accountant", "teacher", "admissions", "attendance_agent", "candidate"]) {
    assert.deepEqual(
      checkEnrollmentTransition({ role, from: "pending", to: "validated" }),
      { allowed: false, error: "role_non_autorise" },
      role
    );
  }
});

test("suspending, closing or withdrawing requires a written reason", () => {
  for (const to of ["suspended", "closed", "withdrawn"] as const) {
    assert.deepEqual(
      checkEnrollmentTransition({ role: "registrar", from: "active", to }),
      { allowed: false, error: "motif_requis" },
      to
    );
  }
});

test("pedagogical enrollment requires a validated administrative enrollment", () => {
  assert.equal(canAttachPedagogicalEnrollment("validated"), true);
  assert.equal(canAttachPedagogicalEnrollment("active"), true);
  for (const status of ["draft", "pending", "suspended", "closed"] as const) {
    assert.equal(canAttachPedagogicalEnrollment(status), false, status);
  }
});

test("synthetic fixtures cover two independent tenants with current and past years", () => {
  const fixtures = generateLMDFixtures();
  assert.equal(fixtures.schools.length, 2);
  const [alpha, beta] = fixtures.schools;
  assert.notEqual(alpha.id, beta.id);

  for (const school of fixtures.schools) {
    const years = fixtures.academicYears.filter((year) => year.school_id === school.id);
    assert.ok(years.some((year) => year.is_current), `${school.slug} current year`);
    assert.ok(years.some((year) => !year.is_current), `${school.slug} closed/past year`);
    assert.ok(fixtures.programs.some((program) => program.school_id === school.id));
    assert.ok(fixtures.academicRules.some((rule) => rule.school_id === school.id));
  }

  // Aucune référence croisée : chaque programme/année appartient à un tenant connu.
  const schoolIds = new Set(fixtures.schools.map((school) => school.id));
  for (const row of [...fixtures.programs, ...fixtures.academicYears, ...fixtures.faculties]) {
    assert.ok(schoolIds.has(row.school_id));
  }
  const alphaPrograms = new Set(
    fixtures.programs.filter((p) => p.school_id === alpha.id).map((p) => p.id)
  );
  for (const program of fixtures.programs.filter((p) => p.school_id === beta.id)) {
    assert.equal(alphaPrograms.has(program.id), false);
  }

  // Déterministe : deux générations identiques, aucune donnée réelle.
  assert.deepEqual(generateLMDFixtures(), fixtures);
});

test("migration adds canonical statuses and an append-only tenant-scoped history", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261227000008_enrollment_lifecycle.sql", import.meta.url),
    "utf8"
  );
  for (const status of ["'draft'", "'pending'", "'validated'", "'closed'"]) {
    assert.ok(sql.includes(status), status);
  }
  assert.match(sql, /create table if not exists public\.enrollment_status_events/);
  assert.match(sql, /foreign key \(administrative_enrollment_id, school_id\)/);
  assert.match(sql, /grant select, insert on public\.enrollment_status_events to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*update[^;]*enrollment_status_events to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*delete[^;]*enrollment_status_events to authenticated/);
});

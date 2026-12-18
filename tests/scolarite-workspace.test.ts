import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  buildScolariteQueues,
  canAccessScolariteWorkspace,
  scolariteActionsForRole,
  totalPendingTasks,
} from "../src/lib/scolarite-workspace.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

/**
 * #201 — espace Scolarité : files de tâches réelles, séparation
 * saisie/validation/publication, gel pilote respecté en navigation.
 */

const COUNTS = {
  enrollments_draft: 2,
  enrollments_pending: 3,
  grades_submitted: 5,
  results_calculated: 4,
  results_validated: 1,
  applications_submitted: 6,
  applications_additional_docs: 2,
};

test("queues cover enrollments, grades, deliberation, publication and admissions", () => {
  const queues = buildScolariteQueues(COUNTS);
  assert.equal(queues.length, 7);
  assert.equal(totalPendingTasks(COUNTS), 23);
  const byAction = new Map(queues.map((queue) => [queue.key, queue.action]));
  assert.equal(byAction.get("inscriptions_brouillon"), "saisie");
  assert.equal(byAction.get("notes_soumises"), "validation");
  assert.equal(byAction.get("resultats_valides"), "publication");
});

test("saisie, validation and publication stay separated by role", () => {
  assert.deepEqual(scolariteActionsForRole("registrar"), ["saisie", "validation", "suivi"]);
  assert.ok(scolariteActionsForRole("director").includes("publication"));
  assert.equal(canAccessScolariteWorkspace("registrar"), true);
  for (const role of ["teacher", "accountant", "admissions", "attendance_agent"]) {
    assert.equal(canAccessScolariteWorkspace(role), false, role);
  }
});

test("scolarité page and overview route exist and resolve the tenant server-side", () => {
  assert.ok(existsSync("src/app/[slug]/scolarite/page.tsx"));
  const page = readFileSync("src/app/[slug]/scolarite/page.tsx", "utf8");
  assert.match(page, /resolveSchoolAccess/);
  assert.match(page, /academic_read/);
  assert.match(page, /canAccessScolariteWorkspace/);
  const route = readFileSync(
    "src/app/api/schools/[slug]/scolarite/overview/route.ts",
    "utf8"
  );
  assert.match(route, /authorizeAcademicRequest/);
  assert.match(route, /eq\("school_id", schoolId\)/);
});

test("navigation hides scolarité in pilot mode and shows it after", () => {
  const pilot = getSchoolNavigation("ucao", "registrar", true);
  assert.ok(!pilot.some((item) => item.label === "Scolarité"));
  const afterPilot = getSchoolNavigation("ucao", "registrar", false);
  assert.ok(afterPilot.some((item) => item.href === "/ucao/scolarite"));
  const teacher = getSchoolNavigation("ucao", "teacher", false);
  assert.ok(!teacher.some((item) => item.label === "Scolarité"));
});

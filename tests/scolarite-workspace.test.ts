import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  SCOLARITE_TASK_LABELS,
  buildScolariteQueues,
  canAccessScolariteWorkspace,
  scolariteActionsForRole,
  scolariteTaskActions,
  scolariteTreatmentErrorLabel,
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

/**
 * #201 — écrans de traitement : actions par tâche et par rôle alignées
 * sur les gardes serveur #171/#185/#187, publication Direction seule.
 */

test("treatment actions follow enrollment, grade and result lifecycles", () => {
  assert.deepEqual(
    scolariteTaskActions({ kind: "enrollment", status: "draft" }, "registrar").map((a) => a.apiValue),
    ["pending"]
  );
  assert.deepEqual(
    scolariteTaskActions({ kind: "enrollment", status: "pending" }, "registrar").map((a) => a.apiValue),
    ["validated", "draft"]
  );
  assert.deepEqual(
    scolariteTaskActions({ kind: "grade", status: "submitted" }, "registrar").map((a) => a.apiValue),
    ["validate"]
  );
  assert.deepEqual(
    scolariteTaskActions({ kind: "result", status: "calculated" }, "registrar").map((a) => a.apiValue),
    ["validate"]
  );
  assert.deepEqual(scolariteTaskActions({ kind: "enrollment", status: "validated" }, "registrar"), []);
  assert.deepEqual(scolariteTaskActions({ kind: "grade", status: "validated" }, "registrar"), []);
});

test("publication stays director-only, other roles get no treatment action", () => {
  assert.deepEqual(
    scolariteTaskActions({ kind: "result", status: "validated" }, "registrar"),
    []
  );
  assert.deepEqual(
    scolariteTaskActions({ kind: "result", status: "validated" }, "director").map((a) => a.apiValue),
    ["publish"]
  );
  for (const role of ["teacher", "accountant", "admissions", "attendance_agent"]) {
    assert.deepEqual(scolariteTaskActions({ kind: "grade", status: "submitted" }, role), [], role);
    assert.deepEqual(scolariteTaskActions({ kind: "result", status: "validated" }, role), [], role);
  }
});

test("treatment error codes get honest French labels", () => {
  assert.match(scolariteTreatmentErrorLabel("fonctionnalite_non_deployee"), /non déployée/);
  assert.match(scolariteTreatmentErrorLabel("role_non_autorise"), /Direction/);
  assert.match(scolariteTreatmentErrorLabel("note_deja_traitee"), /Recharge/);
  assert.match(scolariteTreatmentErrorLabel("code_inconnu"), /erreur/);
  assert.ok(SCOLARITE_TASK_LABELS.enrollment.empty.length > 0);
});

test("treatment screen acts through existing tenant APIs with separated roles", () => {
  const component = readFileSync("src/components/schools/ScolariteTreatment.tsx", "utf8");
  assert.match(component, /administrative-enrollments/);
  assert.match(component, /student-grades/);
  assert.match(component, /student-results/);
  assert.match(component, /scolariteTaskActions\(item, role\)/);
  assert.match(component, /deliberation_reference/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /permissionDenied/);
  const page = readFileSync("src/app/[slug]/scolarite/page.tsx", "utf8");
  assert.match(page, /ScolariteTreatment/);
  assert.match(page, /unavailableKinds/);
  assert.match(page, /in\("status", \["draft", "pending"\]\)/);
  assert.match(page, /in\("status", \["calculated", "validated"\]\)/);
});

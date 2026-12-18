import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  splitTeacherAssignments,
  teacherWorkspaceErrorLabel,
  type TeacherAssignmentDisplay,
} from "../src/lib/teacher-workspace.ts";

/**
 * #433 — écrans Enseignant : affectations actuelles/historiques,
 * cahier de texte via l'API tenant, hors ligne honnête sans file
 * locale simulée, masqué pendant le pilote.
 */

function assignment(
  patch: Partial<TeacherAssignmentDisplay> = {}
): TeacherAssignmentDisplay {
  return {
    id: "a-1",
    label: "INFO-301 Algorithmique",
    groupLabel: "L1-A",
    startsOn: "2026-09-01",
    endsOn: "2027-06-30",
    isActive: true,
    closedAt: null,
    ...patch,
  };
}

test("assignments split into current and historical by covering date", () => {
  const { current, historical } = splitTeacherAssignments(
    [
      assignment({ id: "current" }),
      assignment({ id: "expired", endsOn: "2026-06-30" }),
      assignment({ id: "closed", closedAt: "2026-11-01T00:00:00Z" }),
      assignment({ id: "inactive", isActive: false }),
      assignment({ id: "future", startsOn: "2027-09-01", endsOn: null }),
      assignment({ id: "open", startsOn: null, endsOn: null }),
    ],
    "2026-12-18"
  );
  assert.deepEqual(current.map((entry) => entry.id), ["current", "open"]);
  assert.deepEqual(
    historical.map((entry) => entry.id),
    ["expired", "closed", "inactive", "future"]
  );
});

test("error labels stay honest about scope and deployment", () => {
  assert.match(
    teacherWorkspaceErrorLabel("affectation_hors_perimetre"),
    /hors de ton périmètre/
  );
  assert.match(
    teacherWorkspaceErrorLabel("fonctionnalite_non_deployee"),
    /non déployée/
  );
  assert.match(teacherWorkspaceErrorLabel("ressource_invalide"), /HTTPS/);
});

test("teacher screens wired in school-life, hidden in pilot, API-backed", () => {
  assert.ok(existsSync("src/components/schools/TeacherWorkspace.tsx"));
  const page = readFileSync("src/app/[slug]/school-life/page.tsx", "utf8");
  assert.match(page, /TeacherWorkspace/);
  assert.match(page, /teacherMode && !pilotMode/);
  assert.match(page, /teaching_assignments/);
  assert.match(page, /eq\("teacher_id", access\.teacherId\)/);
  const component = readFileSync(
    "src/components/schools/TeacherWorkspace.tsx",
    "utf8"
  );
  assert.match(component, /lesson-logs/);
  assert.match(component, /Hors ligne/);
  assert.match(component, /pendingSyncCount: 0/);
  assert.match(component, /\/grades/);
});

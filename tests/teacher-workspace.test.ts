import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkLessonLogRevision,
  currentTeacherAssignments,
  resolveTeacherWorkspaceState,
  teacherCanActOnAssignment,
  validateLessonLog,
  visibleTeacherAssignments,
  type TeacherAssignmentScope,
} from "../src/lib/teacher-workspace.ts";

/**
 * #433 — espace Enseignant limité à ses affectations, cahier de texte
 * historisé, états d'interface complets.
 */

const A: TeacherAssignmentScope = {
  id: "a1",
  school_id: "school-a",
  teacher_id: "teacher-1",
  student_group_id: "group-1",
  starts_on: "2026-09-01",
  ends_on: "2027-06-30",
  is_active: true,
};
const OTHER_TEACHER = { ...A, id: "a2", teacher_id: "teacher-2" };
const OTHER_SCHOOL = { ...A, id: "a3", school_id: "school-b" };
const CLOSED = { ...A, id: "a4", closed_at: "2026-12-01T00:00:00Z" };

test("teacher only sees own assignments in own tenant", () => {
  const all = [A, OTHER_TEACHER, OTHER_SCHOOL, CLOSED];
  assert.deepEqual(
    visibleTeacherAssignments(all, "school-a", "teacher-1").map((a) => a.id),
    ["a1", "a4"]
  );
  assert.deepEqual(
    currentTeacherAssignments(all, "school-a", "teacher-1", "2026-12-18").map(
      (a) => a.id
    ),
    ["a1"]
  );
});

test("acting requires an active assignment covering the date", () => {
  assert.equal(teacherCanActOnAssignment(A, "school-a", "teacher-1", "2026-12-18"), true);
  assert.equal(teacherCanActOnAssignment(A, "school-a", "teacher-2", "2026-12-18"), false);
  assert.equal(teacherCanActOnAssignment(A, "school-b", "teacher-1", "2026-12-18"), false);
  assert.equal(teacherCanActOnAssignment(A, "school-a", "teacher-1", "2027-09-01"), false);
  assert.equal(teacherCanActOnAssignment(CLOSED, "school-a", "teacher-1", "2026-12-18"), false);
  assert.equal(teacherCanActOnAssignment(null, "school-a", "teacher-1", "2026-12-18"), false);
});

test("lesson log validation bounds content, progress and resources", () => {
  const ok = validateLessonLog({
    session_date: "2026-12-18",
    title: "Algèbre — espaces vectoriels",
    content: "Définitions et exemples.",
    syllabus_progress_percent: 40,
    resources: [{ title: "Support", url: "https://exemple.invalid/cours" }],
  });
  assert.equal(ok.ok, true);
  assert.equal(
    validateLessonLog({
      session_date: "18/12/2026",
      title: "Séance",
      content: "Contenu",
      syllabus_progress_percent: 40,
    }).ok,
    false
  );
  assert.equal(
    validateLessonLog({
      session_date: "2026-12-18",
      title: "Séance",
      content: "Contenu",
      syllabus_progress_percent: 101,
    }).ok,
    false
  );
  assert.equal(
    validateLessonLog({
      session_date: "2026-12-18",
      title: "Séance",
      content: "Contenu",
      syllabus_progress_percent: 40,
      resources: [{ title: "X", url: "javascript:alert(1)" }],
    }).ok,
    false
  );
});

test("revisions are author-only and always motivated", () => {
  assert.equal(
    checkLessonLogRevision({
      role: "teacher",
      authorTeacherId: "teacher-1",
      actorTeacherId: "teacher-1",
      reason: "Correction du contenu réalisé",
    }).allowed,
    true
  );
  assert.equal(
    checkLessonLogRevision({
      role: "teacher",
      authorTeacherId: "teacher-1",
      actorTeacherId: "teacher-2",
      reason: "Correction",
    }).allowed,
    false
  );
  assert.equal(
    checkLessonLogRevision({
      role: "director",
      authorTeacherId: "teacher-1",
      actorTeacherId: null,
      reason: "Correction",
    }).allowed,
    false
  );
  assert.equal(
    checkLessonLogRevision({
      role: "teacher",
      authorTeacherId: "teacher-1",
      actorTeacherId: "teacher-1",
      reason: "",
    }).allowed,
    false
  );
});

test("workspace states cover loading to permission-denied", () => {
  const base = {
    loading: false,
    permissionDenied: false,
    online: true,
    pendingSyncCount: 0,
    error: false,
    itemCount: 3,
  };
  assert.equal(resolveTeacherWorkspaceState({ ...base, loading: true }), "loading");
  assert.equal(
    resolveTeacherWorkspaceState({ ...base, permissionDenied: true }),
    "permission-denied"
  );
  assert.equal(resolveTeacherWorkspaceState({ ...base, online: false }), "offline");
  assert.equal(
    resolveTeacherWorkspaceState({ ...base, pendingSyncCount: 2 }),
    "pending-sync"
  );
  assert.equal(resolveTeacherWorkspaceState({ ...base, error: true }), "error");
  assert.equal(resolveTeacherWorkspaceState({ ...base, itemCount: 0 }), "empty");
  assert.equal(resolveTeacherWorkspaceState(base), "ready");
});

test("route scopes teacher to own logs and falls back to 503", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/lesson-logs/route.ts",
    "utf8"
  );
  assert.match(route, /affectation_hors_perimetre/);
  assert.match(route, /enseignant_uniquement/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000023_lesson_logs.sql",
    "utf8"
  );
  assert.match(sql, /unique \(lesson_log_id, revision_no\)/);
  assert.match(sql, /grant select, insert on public\.lesson_log_revisions/);
});

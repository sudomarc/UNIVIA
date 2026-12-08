import test from "node:test";
import assert from "node:assert/strict";
import { buildDirectorDashboardSummary } from "../src/lib/director-dashboard.ts";

const courses = [
  { id: "course-b", nom: "Physique", classe_id: "class-b", salle: null, heure_debut: "10:00", heure_fin: "11:00" },
  { id: "course-a", nom: "Mathématiques", classe_id: "class-a", salle: "B12", heure_debut: "08:00", heure_fin: "09:00" },
];

test("summary exposes only aggregate counts and course attendance", () => {
  const result = buildDirectorDashboardSummary({
    students: [
      { id: "student-1", classe_id: "class-a" },
      { id: "student-2", classe_id: "class-a" },
      { id: "student-3", classe_id: "class-b" },
      { id: "student-4", classe_id: "class-b" },
      { id: "student-5", classe_id: "class-b" },
    ],
    courses,
    classes: [
      { id: "class-a", nom: "Licence 1 A" },
      { id: "class-b", nom: "Licence 1 B" },
    ],
    attendance: [
      { student_id: "student-1", course_id: "course-a", statut: "present", source: "scan" },
      { student_id: "student-1", course_id: "course-a", statut: "present", source: "scan" },
      { student_id: "student-2", course_id: "course-a", statut: "absent", source: "manual" },
      { student_id: "student-3", course_id: "course-b", statut: "retard", source: "manual" },
      { student_id: "student-4", course_id: "course-b", statut: "present", source: "scan" },
      { student_id: "archived-student", course_id: "course-a", statut: "present", source: "scan" },
      { student_id: "student-3", course_id: "course-a", statut: "present", source: "scan" },
    ],
  });

  assert.equal(result.activeStudents, 5);
  assert.equal(result.presentStudents, 3);
  assert.equal(result.qrScans, 2);
  assert.equal(result.plannedCourses, 2);
  assert.deepEqual(result.rows.map((row) => row.course), ["Mathématiques", "Physique"]);
  assert.deepEqual(result.rows[0], {
    course: "Mathématiques",
    className: "Licence 1 A",
    room: "B12",
    start: "08:00",
    end: "09:00",
    expected: 2,
    present: 1,
    absent: 1,
  });
  assert.deepEqual(result.rows[1], {
    course: "Physique",
    className: "Licence 1 B",
    room: "Non renseignée",
    start: "10:00",
    end: "11:00",
    expected: 3,
    present: 2,
    absent: 0,
  });
  assert.equal("student_id" in result.rows[0], false);
  assert.equal("code_qr" in result.rows[0], false);
});

test("present KPI counts distinct students across multiple courses", () => {
  const result = buildDirectorDashboardSummary({
    students: [
      { id: "student-1", classe_id: "class-a" },
      { id: "student-2", classe_id: "class-b" },
    ],
    courses: [
      { id: "course-a", nom: "Maths", classe_id: "class-a", salle: "A1", heure_debut: "08:00", heure_fin: "09:00" },
      { id: "course-b", nom: "Physique", classe_id: "class-a", salle: "A2", heure_debut: "10:00", heure_fin: "11:00" },
    ],
    classes: [{ id: "class-a", nom: "Licence 1" }],
    attendance: [
      { student_id: "student-1", course_id: "course-a", statut: "present", source: "scan" },
      { student_id: "student-1", course_id: "course-b", statut: "retard", source: "manual" },
      { student_id: "student-2", course_id: "course-b", statut: "absent", source: "manual" },
    ],
  });

  assert.equal(result.presentStudents, 1);
  assert.equal(result.qrScans, 1);
  assert.deepEqual(result.rows.map((row) => row.present), [1, 1]);
  assert.deepEqual(result.rows.map((row) => row.absent), [0, 1]);
});

test("an empty school day produces explicit zero metrics and no register rows", () => {
  const result = buildDirectorDashboardSummary({
    students: [],
    courses: [],
    classes: [],
    attendance: [],
  });
  assert.deepEqual(result, {
    activeStudents: 0,
    presentStudents: 0,
    qrScans: 0,
    plannedCourses: 0,
    rows: [],
  });
});

test("courses attached to an archived or unavailable class are not reported", () => {
  const result = buildDirectorDashboardSummary({
    students: [{ id: "student-1", classe_id: "archived-class" }],
    courses: [
      { id: "course-archived", nom: "Ancien cours", classe_id: "archived-class", salle: null, heure_debut: "08:00", heure_fin: "09:00" },
    ],
    classes: [],
    attendance: [
      { student_id: "student-1", course_id: "course-archived", statut: "present", source: "scan" },
    ],
  });

  assert.equal(result.plannedCourses, 0);
  assert.equal(result.presentStudents, 0);
  assert.equal(result.qrScans, 0);
  assert.deepEqual(result.rows, []);
});

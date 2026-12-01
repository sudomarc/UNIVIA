import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateTeacherClassAttendance } from "../src/lib/teacher-attendance.ts";

test("class attendance counts validated sessions and excludes validated cancellations", () => {
  const rows = calculateTeacherClassAttendance(
    [{
      id: "course-1", classe_id: "class-1", class_name: "6e A", jour_semaine: 1,
      attendance_tracking_from: "2026-11-01",
    }],
    [
      { course_id: "course-1", activity_date: "2026-11-02", attendance_status: "present", validated: true },
      { course_id: "course-1", activity_date: "2026-11-09", attendance_status: "cancelled", validated: true },
      { course_id: "course-1", activity_date: "2026-11-16", attendance_status: "present", validated: false },
      { course_id: "course-1", activity_date: "2026-11-23", attendance_status: "absent", validated: true },
    ],
    "2026-11",
    "2026-11-30"
  );

  assert.deepEqual(rows, [{
    classe_id: "class-1",
    class_name: "6e A",
    honored_sessions: 1,
    planned_sessions: 3,
    cancelled_sessions: 1,
    attendance_rate_percent: 33.33,
  }]);
});

test("class attendance aggregates courses by class and ignores today and future dates", () => {
  const rows = calculateTeacherClassAttendance(
    [
      {
        id: "course-1", classe_id: "class-1", class_name: "6e A", jour_semaine: 1,
        attendance_tracking_from: "2026-11-01",
      },
      {
        id: "course-2", classe_id: "class-1", class_name: "6e A", jour_semaine: 2,
        attendance_tracking_from: "2026-11-01",
      },
    ],
    [{ course_id: "course-2", activity_date: "2026-11-03", attendance_status: "present", validated: true }],
    "2026-11",
    "2026-11-04"
  );

  assert.deepEqual(rows, [{
    classe_id: "class-1",
    class_name: "6e A",
    honored_sessions: 1,
    planned_sessions: 2,
    cancelled_sessions: 0,
    attendance_rate_percent: 50,
  }]);
});

test("class attendance returns no rate when there are no completed scheduled sessions", () => {
  const rows = calculateTeacherClassAttendance(
    [{
      id: "course-1", classe_id: "class-1", class_name: "6e A", jour_semaine: 4,
      attendance_tracking_from: "2026-11-01",
    }],
    [],
    "2026-11",
    "2026-11-05"
  );

  assert.equal(rows[0]?.planned_sessions, 0);
  assert.equal(rows[0]?.attendance_rate_percent, null);
});

test("class attendance does not infer presence or absence before tracking started", () => {
  const rows = calculateTeacherClassAttendance(
    [{
      id: "course-1", classe_id: "class-1", class_name: "6e A", jour_semaine: 1,
      attendance_tracking_from: "2026-11-10",
    }],
    [{ course_id: "course-1", activity_date: "2026-11-02", attendance_status: "present", validated: true }],
    "2026-11",
    "2026-11-30"
  );

  assert.equal(rows[0]?.planned_sessions, 2);
  assert.equal(rows[0]?.honored_sessions, 0);
  assert.equal(rows[0]?.attendance_rate_percent, 0);
});

test("class attendance counts a duplicated course date only once", () => {
  const rows = calculateTeacherClassAttendance(
    [{
      id: "course-1", classe_id: "class-1", class_name: "6e A", jour_semaine: 1,
      attendance_tracking_from: "2026-11-01",
    }],
    [
      { course_id: "course-1", activity_date: "2026-11-02", attendance_status: "present", validated: true },
      { course_id: "course-1", activity_date: "2026-11-02", attendance_status: "present", validated: true },
    ],
    "2026-11",
    "2026-11-03"
  );

  assert.equal(rows[0]?.honored_sessions, 1);
  assert.equal(rows[0]?.planned_sessions, 1);
  assert.equal(rows[0]?.attendance_rate_percent, 100);
});

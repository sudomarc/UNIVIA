import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateRecordedAttendanceRate, countApplicationsInProgress } from "../src/lib/director-dashboard-overview.ts";
import type { DirectorDashboardSummary } from "../src/lib/director-dashboard.ts";

function summary(rows: DirectorDashboardSummary["rows"]): DirectorDashboardSummary {
  return { activeStudents: 0, presentStudents: 0, qrScans: 0, plannedCourses: rows.length, rows };
}

test("attendance rate uses only explicitly recorded present and absent entries", () => {
  assert.equal(calculateRecordedAttendanceRate(summary([
    { course: "Maths", className: "L1", room: "A1", start: "08:00", end: "10:00", expected: 30, present: 18, absent: 2 },
    { course: "Droit", className: "L2", room: "B1", start: "10:00", end: "12:00", expected: 25, present: 9, absent: 1 },
  ])), 90);
});

test("attendance rate is unknown when no attendance entry was recorded", () => {
  assert.equal(calculateRecordedAttendanceRate(summary([
    { course: "Maths", className: "L1", room: "A1", start: "08:00", end: "10:00", expected: 30, present: 0, absent: 0 },
  ])), null);
});

test("in-progress admissions count only statuses requiring follow-up", () => {
  assert.equal(countApplicationsInProgress({ submitted: 2, underReview: 3, additionalDocsRequested: 4 }), 9);
});

test("director view excludes the old register and date/class/course filters", () => {
  const dashboard = readFileSync("src/components/dashboard/DirectorDashboardLive.tsx", "utf8");
  assert.doesNotMatch(dashboard, /Registre des cours et présences/);
  assert.doesNotMatch(dashboard, /classFilter|courseFilter|filterControl/);
  assert.match(dashboard, /Tâches prioritaires/);
  assert.match(dashboard, /Activité récente/);
  assert.match(dashboard, /Situation financière/);
  assert.match(dashboard, /Actions rapides/);
});

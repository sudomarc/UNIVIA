import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  countMonthlyAttendance,
  guardianMonthlyReportEvent,
  guardianVisiblePresenceStudents,
  isClosedMonth,
  isReportMonth,
  monthWindow,
  monthlyReportDedupeKey,
  previousClosedMonth,
} from "../src/lib/guardian-monthly-report.ts";
import { validateNotificationEvent } from "../src/lib/notification-events.ts";
import type { GuardianLink } from "../src/lib/guardian-portal.ts";

/**
 * #578 — rapport mensuel parent : mois clos, pointages réellement
 * enregistrés, portail dormant et diffusion idempotente via l'outbox.
 */

const LINK: GuardianLink = {
  school_id: "ecole-a",
  student_id: "student-1",
  guardian_user_id: "guardian-1",
  status: "active",
  consent_status: "granted",
  allowed_scopes: ["presence"],
  validated_by: "director-1",
};

test("only closed calendar months are accepted in the school time zone", () => {
  assert.equal(isReportMonth("2026-11"), true);
  assert.equal(isReportMonth("2026-13"), false);
  assert.equal(isReportMonth("2026-1"), false);
  assert.equal(isReportMonth(null), false);

  assert.equal(previousClosedMonth("2026-12-20"), "2026-11");
  assert.equal(previousClosedMonth("2027-01-01"), "2026-12");
  assert.equal(isClosedMonth("2026-11", "2026-12-01"), true);
  assert.equal(isClosedMonth("2026-12", "2026-12-20"), false);
  assert.equal(isClosedMonth("2026-13", "2026-12-20"), false);
  assert.deepEqual(monthWindow("2026-11"), {
    startAt: "2026-11-01T00:00:00.000Z",
    endAt: "2026-12-01T00:00:00.000Z",
  });
  assert.throws(() => monthWindow("mois-invalide"));
});

test("monthly counts use only recorded statuses", () => {
  const counts = countMonthlyAttendance([
    { statut: "present" },
    { statut: "absent" },
    { statut: "retard" },
    { statut: "retard" },
    { statut: "inconnu" },
    { statut: null },
  ]);
  assert.deepEqual(counts, {
    present_count: 1,
    absent_count: 1,
    late_count: 2,
    total_count: 4,
  });
  assert.deepEqual(countMonthlyAttendance([]), {
    present_count: 0,
    absent_count: 0,
    late_count: 0,
    total_count: 0,
  });
});

test("notification event is catalogued, idempotent and content-safe", () => {
  const event = guardianMonthlyReportEvent({
    schoolSlug: "ecole-a",
    schoolId: "ecole-a",
    guardianUserId: "guardian-1",
    studentId: "student-1",
    month: "2026-11",
  });
  assert.ok(event);
  assert.equal(event.event_code, "guardian.monthly_attendance_report");
  assert.equal(
    event.action_path,
    "/ecole-a/guardian/monthly-reports?month=2026-11"
  );
  assert.equal(
    event.dedupe_key,
    monthlyReportDedupeKey({
      schoolId: "ecole-a",
      guardianUserId: "guardian-1",
      studentId: "student-1",
      month: "2026-11",
    })
  );
  assert.doesNotMatch(event.dedupe_key, /^[^A-Za-z]/);
  assert.doesNotMatch(JSON.stringify(event.payload), /student-1|guardian-1/);
  const validated = validateNotificationEvent(event, "ecole-a");
  assert.equal(validated.ok, true);
  assert.equal(
    guardianMonthlyReportEvent({
      schoolSlug: "../ecole-a",
      schoolId: "ecole-a",
      guardianUserId: "guardian-1",
      studentId: "student-1",
      month: "2026-11",
    }),
    null
  );
});

test("only active, validated, consented presence links expose students", () => {
  const otherSchool = { ...LINK, school_id: "ecole-b", student_id: "student-2" };
  const noScope = { ...LINK, student_id: "student-3", allowed_scopes: ["deadlines"] };
  const noConsent = { ...LINK, student_id: "student-4", consent_status: "refused" };
  assert.deepEqual(
    guardianVisiblePresenceStudents([LINK, otherSchool, noScope, noConsent], "ecole-a", true),
    ["student-1"]
  );
  assert.deepEqual(guardianVisiblePresenceStudents([LINK], "ecole-a", false), []);
});

test("migration stores immutable tenant-scoped snapshots and aligns outbox events", () => {
  const sql = readFileSync(
    "supabase/migrations/20261230000000_guardian_monthly_attendance_reports.sql",
    "utf8"
  );
  assert.match(sql, /create table if not exists public\.guardian_monthly_attendance_reports/);
  assert.match(sql, /guardian_monthly_report_tenant_mismatch/);
  assert.match(sql, /guardian_monthly_report_not_allowed/);
  assert.match(sql, /guardian_monthly_report_immutable/);
  assert.match(sql, /guardian reads own monthly attendance reports/);
  assert.match(sql, /revoke all on public\.guardian_monthly_attendance_reports from anon, authenticated/);
  assert.match(sql, /grant select, insert on public\.guardian_monthly_attendance_reports to service_role/);
  assert.doesNotMatch(sql, /grant (update|delete)[^;]*to (authenticated|service_role)/);
  assert.match(sql, /'guardian\.monthly_attendance_report'/);
  assert.match(sql, /'payment\.overdue_alert'/);
  assert.match(sql, /'action_request\.decided'/);
});

test("generation is cron-secret protected, dormant by default and idempotent", () => {
  const cron = readFileSync(
    "src/app/api/cron/guardian-monthly-attendance-reports/route.ts",
    "utf8"
  );
  assert.ok(cron.indexOf("authorizedCron(request)") < cron.indexOf("guardianPortalEnabled()"));
  assert.match(cron, /timingSafeEqual/);
  assert.match(cron, /CRON_SECRET/);
  assert.match(cron, /isClosedMonth\(month\)/);
  assert.match(cron, /monthlyReportDedupeKey/);
  assert.match(cron, /guardian_monthly_attendance_reports/);
  assert.match(cron, /emitNotificationFromServer/);
  assert.doesNotMatch(cron, /sendEmail/);

  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons: Array<{ path: string; schedule: string }>;
  };
  assert.ok(
    vercel.crons.some(
      (cronJob) =>
        cronJob.path === "/api/cron/guardian-monthly-attendance-reports" &&
        cronJob.schedule === "0 0 1 * *"
    )
  );
});

test("guardian read API fails closed and never trusts a client student id", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/guardian/monthly-reports/route.ts",
    "utf8"
  );
  assert.ok(
    route.indexOf("if (!guardianPortalEnabled())") <
      route.indexOf("const token = requestAccessToken")
  );
  assert.match(route, /guardianVisiblePresenceStudents/);
  assert.match(route, /\.eq\("guardian_user_id", user\.id\)/);
  assert.match(route, /\.eq\("school_id", school\.id\)/);
  assert.match(route, /visibleStudents\.includes\(requestedStudentId\)/);
  assert.match(route, /fonctionnalite_non_deployee/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assessObligation,
  overdueAlertDedupeKey,
  overdueThresholdReached,
  todayInTimezone,
} from "../src/lib/overdue.ts";

/**
 * #316 — échéances dépassées, alertes dédupliquées, aucune sanction.
 */

test("obligation states distinguish upcoming, overdue, partial and settled", () => {
  const today = "2026-12-17";
  assert.deepEqual(
    assessObligation({ dueDate: "2027-01-15", amountGnf: 100_000, collectedGnf: 0 }, today),
    { state: "a_echoir", remaining_gnf: 100_000, days_overdue: 0 }
  );
  assert.deepEqual(
    assessObligation({ dueDate: "2026-12-10", amountGnf: 100_000, collectedGnf: 0 }, today),
    { state: "en_retard", remaining_gnf: 100_000, days_overdue: 7 }
  );
  assert.deepEqual(
    assessObligation({ dueDate: "2026-12-10", amountGnf: 100_000, collectedGnf: 40_000 }, today),
    { state: "partiellement_paye", remaining_gnf: 60_000, days_overdue: 7 }
  );
  assert.deepEqual(
    assessObligation(
      { dueDate: "2026-12-10", amountGnf: 100_000, collectedGnf: 60_000, advantageGnf: 25_000, creditAppliedGnf: 15_000 },
      today
    ),
    { state: "solde", remaining_gnf: 0, days_overdue: 0 }
  );
});

test("today is computed in the school timezone", () => {
  // 2026-12-17T23:30Z = 2026-12-18 à Tokyo, encore le 17 à Conakry.
  const instant = new Date("2026-12-17T23:30:00.000Z");
  assert.equal(todayInTimezone("Africa/Conakry", instant), "2026-12-17");
  assert.equal(todayInTimezone("Asia/Tokyo", instant), "2026-12-18");
});

test("alert thresholds and dedupe keys are stable per obligation", () => {
  assert.equal(overdueThresholdReached(0), null);
  assert.equal(overdueThresholdReached(3), 1);
  assert.equal(overdueThresholdReached(7), 7);
  assert.equal(overdueThresholdReached(45), 30);
  const key = overdueAlertDedupeKey({
    studentId: "s1",
    feeId: "f1",
    dueDate: "2026-12-10",
    thresholdDays: 7,
  });
  assert.equal(key, "overdue:s1:f1:2026-12-10:7");
});

test("migration adds alert history and dedupe without any sanction", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000007_overdue_alerts.sql",
    "utf8"
  );
  assert.match(migration, /alter column payment_id drop not null/);
  assert.match(migration, /overdue_alerts_dedupe_uidx/);
  assert.match(migration, /recipient_role/);
  assert.match(migration, /retry_count/);
  assert.doesNotMatch(migration, /create (table|trigger|function)[^;]*(block|sanction|suspend)/i);
});

test("route is accountant-only, excludes pending payments, applies no sanction", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/overdue/route.ts",
    "utf8"
  );
  assert.match(route, /student_finance_read/);
  assert.match(route, /\.in\("validation_status", \["validated", "legacy"\]\)/);
  assert.match(route, /ignoreDuplicates: true/);
  assert.match(route, /sanctions_applied: 0/);
  assert.match(route, /todayInTimezone/);
});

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

test("alerte échéance via outbox : événement catalogue dédupliqué par palier", async () => {
  const { overdueAlertEvent, emitNotificationEvent } = await import(
    "../src/lib/notification-emit.ts"
  );
  const { validateNotificationEvent } = await import(
    "../src/lib/notification-events.ts"
  );
  const event = overdueAlertEvent({
    studentId: "11111111-1111-4111-8111-111111111111",
    feeId: "22222222-2222-4222-8222-222222222222",
    dueDate: "2026-12-01",
    thresholdDays: 7,
    schoolSlug: "demo-ecole",
  });
  assert.equal(event.event_code, "payment.overdue_alert");
  assert.equal(validateNotificationEvent(event, "demo-ecole").ok, true);
  // Même palier rejoué : même clé, aucun doublon outbox.
  assert.equal(
    overdueAlertEvent({
      studentId: "11111111-1111-4111-8111-111111111111",
      feeId: "22222222-2222-4222-8222-222222222222",
      dueDate: "2026-12-01",
      thresholdDays: 7,
      schoolSlug: "demo-ecole",
    }).dedupe_key,
    event.dedupe_key
  );
  const seen = new Set<string>();
  const deps = {
    getPreferences: async () => ({ in_app_enabled: false, email_enabled: false }),
    insertOutbox: async (rows: { dedupe_key: string; channel: string }[]) => {
      let inserted = 0;
      for (const row of rows) {
        const key = `${row.dedupe_key}:${row.channel}`;
        if (!seen.has(key)) {
          seen.add(key);
          inserted += 1;
        }
      }
      return { inserted };
    },
  };
  const input = {
    schoolId: "33333333-3333-4333-8333-333333333333",
    schoolSlug: "demo-ecole",
    recipientUserId: "44444444-4444-4444-8444-444444444444",
    event,
  };
  // Obligatoire : le désabonnement ne supprime pas l'alerte comptable.
  const first = await emitNotificationEvent(deps, input);
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.inserted, 1);
  const replay = await emitNotificationEvent(deps, input);
  assert.equal(replay.ok, true);
  if (replay.ok) assert.equal(replay.replayed, true);
});

test("route échéances : émission outbox comptables, zéro sanction", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/overdue/route.ts",
    "utf8"
  );
  assert.match(route, /emitNotificationFromServer/);
  assert.match(route, /overdueAlertEvent/);
  assert.match(route, /\.eq\("role", "accountant"\)/);
  assert.match(route, /outbox_inserted/);
  assert.match(route, /sanctions_applied: 0/);
});

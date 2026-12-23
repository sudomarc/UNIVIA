import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  computeFinanceMonthlyReport,
  financeMonthlyReportDedupeKey,
  financeMonthlyReportEvent,
  isClosedMonth,
  isReportMonth,
  monthWindow,
  previousClosedMonth,
} from "../src/lib/finance-monthly-report.ts";
import { validateNotificationEvent } from "../src/lib/notification-events.ts";

test("finance monthly report accepts only closed months", () => {
  assert.equal(isReportMonth("2026-11"), true);
  assert.equal(isReportMonth("2026-13"), false);
  assert.equal(previousClosedMonth("2026-12-20"), "2026-11");
  assert.equal(isClosedMonth("2026-11", "2026-12-01"), true);
  assert.equal(isClosedMonth("2026-12", "2026-12-01"), false);
  assert.deepEqual(monthWindow("2026-11"), { startAt: "2026-11-01", endAt: "2026-12-01" });
});

test("computeFinanceMonthlyReport aggregates collected, digital, pending and arrears", () => {
  const report = computeFinanceMonthlyReport({
    month: "2026-11",
    payments: [
      { montant_gnf: 100000, validation_status: "validated", recu_le: "2026-11-02", payment_method_type: "mobile_money", provider_reference: "MM-001" },
      { montant_gnf: 50000, validation_status: "legacy", recu_le: "2026-11-03", payment_method_type: "cash", provider_reference: null },
      { montant_gnf: 25000, validation_status: "pending", recu_le: "2026-11-04", payment_method_type: "bank_transfer", provider_reference: "TR-9" },
      { montant_gnf: 15000, validation_status: "rejected", recu_le: "2026-11-05", payment_method_type: "cash", provider_reference: null },
    ],
    overdue: [
      { days_overdue: 10, remaining_gnf: 70000 },
      { days_overdue: 0, remaining_gnf: 10000 },
    ],
  });

  assert.deepEqual(report, {
    month: "2026-11",
    collected_count: 2,
    collected_amount_gnf: 150000,
    pending_count: 1,
    pending_amount_gnf: 25000,
    rejected_count: 1,
    rejected_amount_gnf: 15000,
    digital_collected_count: 1,
    digital_collected_amount_gnf: 100000,
    digital_reference_count: 2,
    overdue_count: 1,
    overdue_amount_gnf: 70000,
    transaction_count: 4,
  });
});

test("finance monthly report event is idempotent and catalogued", () => {
  const event = financeMonthlyReportEvent({ schoolId: "school-a", schoolSlug: "ecole-a", month: "2026-11" });
  assert.ok(event);
  assert.equal(event.event_code, "finance.monthly_report_generated");
  assert.equal(event.dedupe_key, financeMonthlyReportDedupeKey({ schoolId: "school-a", month: "2026-11" }));
  assert.equal(event.action_path, "/ecole-a/reports?month=2026-11");
  assert.deepEqual(validateNotificationEvent(event, "ecole-a"), { ok: true, value: { ...event, mandatory: true, channels: ["in_app"], payload: { reference: "rapport-financier:2026-11", period: "2026-11" } } });
});

test("cron and migration are wired for automatic finance reports", () => {
  const cron = readFileSync("src/app/api/cron/finance-monthly-reports/route.ts", "utf8");
  assert.match(cron, /CRON_SECRET/);
  assert.match(cron, /timingSafeEqual/);
  assert.match(cron, /finance_monthly_reports/);
  assert.match(cron, /emitNotificationFromServer/);
  assert.match(cron, /isClosedMonth/);

  const migration = readFileSync("supabase/migrations/20261230000100_finance_monthly_reports.sql", "utf8");
  assert.match(migration, /create table if not exists public\.finance_monthly_reports/);
  assert.match(migration, /finance\.monthly_report_generated/);
  assert.match(migration, /revoke all on public\.finance_monthly_reports from anon, authenticated/);
  assert.match(migration, /school finance reads monthly reports/);
  assert.doesNotMatch(migration, /grant (insert|update|delete) on public\.finance_monthly_reports to authenticated/);

  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: Array<{ path: string }> };
  assert.ok(vercel.crons.some((entry) => entry.path === "/api/cron/finance-monthly-reports"));
});

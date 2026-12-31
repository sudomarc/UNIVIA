import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildReportCsv,
  buildReportPdf,
  computeAdmissionsConversion,
  computeEnrollmentHeadcount,
  computeFinanceCollected,
  computeFinanceStudentDetail,
  unavailableKpi,
} from "../src/lib/reporting-kpi.ts";
import { canAccessKpi } from "../src/lib/reporting.ts";

/**
 * #434 — calculs KPI branchés sur les sources, export PDF/CSV
 * journalisé, aucune valeur inventée, nominatif Comptabilité seule.
 */

test("enrollment headcount counts validated/active and suppresses small cells", () => {
  const rows = [
    ...Array.from({ length: 6 }, () => ({ status: "validated", program_id: "p1" })),
    { status: "active", program_id: "p2" },
    { status: "draft", program_id: "p1" },
    { status: "suspended", program_id: "p1" },
  ];
  const value = computeEnrollmentHeadcount(rows);
  assert.equal(value.value, 7);
  assert.deepEqual(value.cells, [
    { key: null, count: null, suppressed: true },
    { key: null, count: null, suppressed: true },
  ]);
});

test("enrollment total below the privacy threshold is withheld", () => {
  const value = computeEnrollmentHeadcount(
    Array.from({ length: 4 }, () => ({ status: "active", program_id: "small" }))
  );
  assert.equal(value.status, "indisponible");
  assert.equal(value.value, null);
  assert.equal(value.numerator, null);
  assert.equal(value.reason, "seuil_confidentialite");
  assert.deepEqual(value.cells, [
    { key: null, count: null, suppressed: true },
  ]);
});

test("admissions conversion is accepted over submitted, null when empty", () => {
  const value = computeAdmissionsConversion([
    { status: "accepted", submitted_at: "2026-12-01T00:00:00Z" },
    { status: "converted", submitted_at: "2026-12-01T00:00:00Z" },
    { status: "rejected", submitted_at: "2026-12-01T00:00:00Z" },
    { status: "under_review", submitted_at: "2026-12-01T00:00:00Z" },
    { status: "draft", submitted_at: null },
  ]);
  assert.equal(value.value, 0.5);
  assert.equal(value.numerator, 2);
  assert.equal(value.denominator, 4);
  const empty = computeAdmissionsConversion([]);
  assert.equal(empty.value, null);
  assert.equal(empty.reason, "aucune_candidature_soumise");
});

test("finance aggregate excludes pending/rejected, keeps validated and legacy", () => {
  const rows = [
    { student_id: "s1", montant_gnf: 100000, validation_status: "validated" },
    { student_id: "s1", montant_gnf: 50000, validation_status: "legacy" },
    { student_id: "s2", montant_gnf: 999999, validation_status: "pending" },
    { student_id: "s2", montant_gnf: 888888, validation_status: "rejected" },
  ];
  assert.equal(computeFinanceCollected(rows).value, 150000);
  const detail = computeFinanceStudentDetail(rows);
  assert.deepEqual(detail.detail, [{ student_id: "s1", total_gnf: 150000 }]);
  // Détail nominatif : Direction refusée, Comptabilité seule.
  assert.equal(canAccessKpi("director", "finance_student_detail", false), false);
  assert.equal(canAccessKpi("accountant", "finance_student_detail", false), true);
});

test("unavailable KPIs are motivated, never invented; official stats blocked", () => {
  assert.equal(unavailableKpi("attendance_rate", false).status, "indisponible");
  assert.equal(unavailableKpi("attendance_rate", false).value, null);
  assert.equal(unavailableKpi("progression_rate", false).reason, "regles_non_validees");
  assert.equal(canAccessKpi("director", "progression_rate", false), false);
});

test("PDF and CSV exports carry scope and values, CSV injection neutralised", () => {
  const values = [
    computeFinanceCollected([
      { student_id: "s1", montant_gnf: 150000, validation_status: "validated" },
    ]),
    unavailableKpi("attendance_rate", false),
  ];
  const pdf = buildReportPdf({
    schoolName: "Institut Exemple",
    periodStart: "2026-12-01",
    periodEnd: "2026-12-31",
    fingerprint: "abcd1234",
    computedAt: "2026-12-18T01:00:00Z",
    values,
  });
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  const csv = buildReportCsv(values);
  assert.match(csv, /finance_collected_aggregate/);
  assert.match(csv, /150000/);
  assert.match(csv, /indisponible/);
  const evil = buildReportCsv([
    { ...values[0], label: "=2+5" },
  ]);
  assert.match(evil, /"'=2\+5"/);
});

test("route journals before generating and recomputes role guards", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/reports/route.ts",
    "utf8"
  );
  assert.ok(route.indexOf("report_export_journal") < route.indexOf("const pdf = buildReportPdf"));
  assert.match(route, /computeKpiValues/);
  assert.match(route, /x-scope-fingerprint/);
  const server = readFileSync("src/lib/reporting-kpi-server.ts", "utf8");
  assert.match(server, /canAccessKpi/);
  assert.match(server, /students\.school_id/);
});

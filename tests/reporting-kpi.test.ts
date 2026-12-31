import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  buildReportCsv,
  buildReportPdf,
  computeAdmissionsConversion,
  computeEnrollmentHeadcount,
  computeFinanceCollected,
  computeFinanceStudentDetail,
  isKpiSourceLimitExceeded,
  MAX_KPI_SOURCE_ROWS,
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

test("KPI source limit detects truncation instead of treating a capped page as a total", () => {
  assert.equal(isKpiSourceLimitExceeded(MAX_KPI_SOURCE_ROWS - 1), false);
  assert.equal(isKpiSourceLimitExceeded(MAX_KPI_SOURCE_ROWS), false);
  assert.equal(isKpiSourceLimitExceeded(MAX_KPI_SOURCE_ROWS + 1), true);

  const server = readFileSync("src/lib/reporting-kpi-server.ts", "utf8");
  assert.equal(
    server.split(".limit(KPI_SOURCE_PROBE_LIMIT)").length - 1,
    4,
    "every source query must read one sentinel row beyond the published maximum",
  );
  assert.match(server, /limite_source_atteinte/);
});

test("server KPI calculations with more than 10000 source rows are unavailable, not truncated totals", async () => {
  const rowsByTable: Record<string, Record<string, unknown>[]> = {
    administrative_enrollments: Array.from({ length: MAX_KPI_SOURCE_ROWS + 1 }, () => ({
      status: "active",
      program_id: "synthetic-program",
    })),
    applications: Array.from({ length: MAX_KPI_SOURCE_ROWS + 1 }, () => ({
      status: "accepted",
      submitted_at: "2026-12-01T00:00:00.000Z",
    })),
    payments: Array.from({ length: MAX_KPI_SOURCE_ROWS + 1 }, () => ({
      student_id: "synthetic-student",
      montant_gnf: 100,
      validation_status: "validated",
    })),
  };
  const limits: number[] = [];
  const mockSupabaseAdmin = {
    from(table: string) {
      const query = {
        select() { return query; },
        eq() { return query; },
        gte() { return query; },
        lte() { return query; },
        limit(value: number) {
          limits.push(value);
          return query;
        },
        then(
          resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown,
          reject?: (reason: unknown) => unknown,
        ) {
          return Promise.resolve({ data: rowsByTable[table] ?? [], error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  const sourcePath = "src/lib/reporting-kpi-server.ts";
  const source = readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: sourcePath,
  });
  const moduleExports: Record<string, unknown> = {};
  const serverModule = { exports: moduleExports };
  const routeDependencies: Record<string, unknown> = {
    "server-only": {},
    "@/lib/supabase-admin": {
      createSupabaseAdmin: () => mockSupabaseAdmin,
    },
    "@/lib/reporting-kpi": {
      computeAdmissionsConversion,
      computeEnrollmentHeadcount,
      computeFinanceCollected,
      computeFinanceStudentDetail,
      isKpiSourceLimitExceeded,
      MAX_KPI_SOURCE_ROWS,
      unavailableKpi,
    },
    "@/lib/reporting": { canAccessKpi },
  };
  runInNewContext(compiled.outputText, {
    exports: moduleExports,
    module: serverModule,
    require: (specifier: string) => {
      if (!(specifier in routeDependencies)) {
        throw new Error(`Unexpected reporting dependency: ${specifier}`);
      }
      return routeDependencies[specifier];
    },
  });
  const { computeKpiValues } = serverModule.exports as {
    computeKpiValues: (input: {
      schoolId: string;
      role: string;
      kpiCodes: string[];
      periodStart: string;
      periodEnd: string;
      rulesValidated: boolean;
    }) => Promise<{ code: string; status: string; value: number | null; reason: string | null }[]>;
  };

  const values = await computeKpiValues({
    schoolId: "synthetic-school",
    role: "director",
    kpiCodes: [
      "enrollment_headcount",
      "admissions_conversion",
      "finance_collected_aggregate",
    ],
    periodStart: "2026-12-01",
    periodEnd: "2026-12-31",
    rulesValidated: false,
  });
  assert.deepEqual(
    Array.from(values, ({ code, status, value, reason }) => ({ code, status, value, reason })),
    [
      { code: "enrollment_headcount", status: "indisponible", value: null, reason: "limite_source_atteinte" },
      { code: "admissions_conversion", status: "indisponible", value: null, reason: "limite_source_atteinte" },
      { code: "finance_collected_aggregate", status: "indisponible", value: null, reason: "limite_source_atteinte" },
    ],
  );
  assert.deepEqual(limits, Array.from({ length: 3 }, () => MAX_KPI_SOURCE_ROWS + 1));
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

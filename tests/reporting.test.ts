import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KPI_DICTIONARY,
  canAccessKpi,
  dataFreshness,
  definitionsForRole,
  exportScopeFingerprint,
  suppressSmallCells,
  validateExportRequest,
} from "../src/lib/reporting.ts";
import { csvEscape } from "../src/lib/csv.ts";

/**
 * #434 — dictionnaire KPI documenté, Direction en agrégats seulement,
 * détail nominatif Comptabilité, fraîcheur, exports journalisés et
 * protégés contre l'injection CSV.
 */

test("every KPI has definition, source and formula", () => {
  for (const kpi of KPI_DICTIONARY) {
    assert.ok(kpi.definition.length > 10, kpi.code);
    assert.ok(kpi.source.length > 3, kpi.code);
    assert.ok(kpi.formula.length > 3, kpi.code);
    assert.ok(kpi.roles.length > 0, kpi.code);
  }
});

test("reports UI contains valid French text, not mojibake", () => {
  const workspace = readFileSync("src/components/schools/ReportsWorkspace.tsx", "utf8");
  assert.doesNotMatch(workspace, /[�ǸǷ]/);
  for (const label of [
    "Étudiants actifs",
    "Dépenses",
    "règlements",
    "Présences du jour",
    "Résultats et taux de réussite",
    "Bientôt",
  ]) {
    assert.ok(workspace.includes(label), label);
  }
});

test("director sees aggregates only, accountant the nominative detail", () => {
  const director = definitionsForRole("director").map((k) => k.code);
  assert.ok(director.includes("finance_collected_aggregate"));
  assert.ok(!director.includes("finance_student_detail"));
  assert.equal(canAccessKpi("director", "finance_student_detail", true), false);
  assert.equal(canAccessKpi("accountant", "finance_student_detail", false), true);
  assert.equal(canAccessKpi("teacher", "enrollment_headcount", true), false);
});

test("official academic statistics require validated rules", () => {
  assert.equal(canAccessKpi("director", "progression_rate", false), false);
  assert.equal(canAccessKpi("director", "progression_rate", true), true);
  const refused = validateExportRequest("director", {
    kpi_codes: ["progression_rate"],
    period_start: "2026-09-01",
    period_end: "2026-12-31",
    format: "csv",
  });
  assert.equal(refused.ok, false);
});

test("small cells and one complementary cell hide counts to prevent differencing", () => {
  const cells = suppressSmallCells(
    [{ count: 0 }, { count: 2 }, { count: 5 }, { count: 40 }],
    5
  );
  assert.deepEqual(
    cells.map((c) => c.suppressed),
    [false, true, true, false]
  );
  assert.deepEqual(cells.map((c) => c.count), [0, null, null, 40]);
});

test("freshness reports incompleteness instead of inventing values", () => {
  const fresh = dataFreshness({
    expected: 100,
    received: 80,
    updatedAt: "2026-12-18T00:00:00Z",
    now: "2026-12-18T12:00:00Z",
    maxAgeHours: 24,
  });
  assert.equal(fresh.completenessRatio, 0.8);
  assert.equal(fresh.missing, 20);
  assert.equal(fresh.stale, false);
  const unknown = dataFreshness({
    expected: 0,
    received: 0,
    updatedAt: null,
    now: "2026-12-18T12:00:00Z",
    maxAgeHours: 24,
  });
  assert.equal(unknown.completenessRatio, null);
  assert.equal(unknown.stale, true);
});

test("export scope fingerprint is reproducible and scope-sensitive", () => {
  const base = {
    schoolId: "school-a",
    kpiCodes: ["attendance_rate", "enrollment_headcount"],
    periodStart: "2026-09-01",
    periodEnd: "2026-12-31",
    filters: { formation: "info" },
  };
  assert.equal(exportScopeFingerprint(base), exportScopeFingerprint({ ...base, kpiCodes: [...base.kpiCodes].reverse() }));
  assert.notEqual(
    exportScopeFingerprint(base),
    exportScopeFingerprint({ ...base, schoolId: "school-b" })
  );
  assert.match(exportScopeFingerprint(base), /^[0-9a-f]{8}$/);
});

test("csv export neutralises formula injection", () => {
  assert.equal(csvEscape("=2+5"), `"'=2+5"`);
  assert.equal(csvEscape("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(csvEscape("normal"), `"normal"`);
});

test("route journals exports and falls back to 503", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/reports/route.ts",
    "utf8"
  );
  assert.match(route, /definitionsForRole/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000024_report_export_journal.sql",
    "utf8"
  );
  assert.match(sql, /grant select, insert on public\.report_export_journal/);
});

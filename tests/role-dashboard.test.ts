import test from "node:test";
import assert from "node:assert/strict";
import { buildClassDistribution, buildFinancePeriodTrend } from "../src/lib/role-dashboard.ts";

test("class distribution counts active students and sorts by descending headcount", () => {
  const rows = buildClassDistribution(
    [
      { id: "a", nom: "Licence 1" },
      { id: "b", nom: "Licence 2" },
      { id: "c", nom: "Licence 3" },
    ],
    [
      { classe_id: "a" },
      { classe_id: "a" },
      { classe_id: "b" },
      { classe_id: null },
      { classe_id: "a" },
    ],
  );
  assert.deepEqual(rows, [
    { className: "Licence 1", students: 3 },
    { className: "Licence 2", students: 1 },
    { className: "Licence 3", students: 0 },
  ]);
});

test("finance trend has six months and aggregates only records in those months", () => {
  const rows = buildFinancePeriodTrend(
    "2026-12-08",
    [
      { montant_gnf: 100, recu_le: "2026-07-01T10:00:00Z" },
      { montant_gnf: 250, recu_le: "2026-12-02T11:00:00Z" },
      { montant_gnf: 900, recu_le: "2026-06-30T23:00:00Z" },
    ],
    [
      { montant_gnf: 50, date_depense: "2026-07-31" },
      { montant_gnf: "75", date_depense: "2026-12-01" },
      { montant_gnf: 800, date_depense: "2026-06-30" },
    ],
  );
  assert.equal(rows.length, 6);
  assert.equal(rows[0].key, "2026-07");
  assert.equal(rows[0].collected, 100);
  assert.equal(rows[0].expenses, 50);
  assert.equal(rows[5].key, "2026-12");
  assert.equal(rows[5].collected, 250);
  assert.equal(rows[5].expenses, 75);
});

test("finance trend rejects invalid dates and unsafe amounts", () => {
  assert.throws(() => buildFinancePeriodTrend("2026-13-01", [], []), /dashboard_finance_date_invalid/);
  assert.throws(() => buildFinancePeriodTrend("2026-02-30", [], []), /dashboard_finance_date_invalid/);
  assert.throws(() => buildFinancePeriodTrend("2026-12-08", [{ montant_gnf: -1, recu_le: "2026-12-01" }], []), /dashboard_finance_amount_invalid/);
});

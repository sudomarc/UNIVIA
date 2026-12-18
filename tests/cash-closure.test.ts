import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkCashClosureInput,
  closureDiscrepancy,
  summarizeCashClosure,
} from "../src/lib/cash-closure.ts";

/** #536 — clôture : validés seulement, espèces attendues, écart explicite. */

test("seuls les paiements validés comptent dans l'encaissé", () => {
  const summary = summarizeCashClosure([
    { montant_gnf: 500000, method: "cash", validation_status: "validated" },
    { montant_gnf: 300000, method: "mobile_money", validation_status: "validated" },
    { montant_gnf: 999000, method: "cash", validation_status: "pending" },
    { montant_gnf: 111000, method: "cash", validation_status: "rejected" },
  ]);
  assert.equal(summary.collectedGnf, 800000);
  assert.equal(summary.cashExpectedGnf, 500000);
  assert.equal(summary.paymentsCount, 2);
});

test("écart = compté moins attendu, positif ou négatif", () => {
  const summary = summarizeCashClosure([
    { montant_gnf: 500000, method: "cash", validation_status: "validated" },
  ]);
  assert.equal(closureDiscrepancy(summary, 500000), 0);
  assert.equal(closureDiscrepancy(summary, 480000), -20000);
});

test("entrée de clôture bornée", () => {
  assert.equal(checkCashClosureInput({ counted_cash_gnf: 500000 }).ok, true);
  assert.equal(checkCashClosureInput({ counted_cash_gnf: -1 }).ok, false);
  assert.equal(checkCashClosureInput({}).ok, false);
});

test("migration clôtures : une par jour, RLS finance, non appliquée", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261228000002_cash_closures.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /cash_closures_school_day_uidx/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /NON appliquée en Production/);
});

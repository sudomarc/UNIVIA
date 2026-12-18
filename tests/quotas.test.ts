import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  evaluateQuota,
  isQuotaPeriodKey,
  quotaPeriodKey,
  QUOTA_SOURCES,
} from "../src/lib/quotas.ts";

/**
 * #211 — quotas : seuils, périodes, renouvellement, isolation des
 * sources ; avertir par défaut, bloquer seulement si validé.
 */

test("thresholds produce ok, warning then exceeded", () => {
  assert.equal(evaluateQuota("students", 50, 100).state, "ok");
  assert.equal(evaluateQuota("students", 80, 100).state, "warning");
  assert.equal(evaluateQuota("students", 100, 100).state, "warning");
  const exceeded = evaluateQuota("students", 101, 100);
  assert.equal(exceeded.state, "exceeded");
  assert.equal(exceeded.percent, 101);
  assert.equal(evaluateQuota("students", null, 100).state, "unknown");
  assert.equal(evaluateQuota("students", 10, null).state, "unknown");
});

test("blocking requires a validated commercial policy, never data loss", () => {
  assert.equal(evaluateQuota("users", 20, 10).action, "warn");
  assert.equal(
    evaluateQuota("users", 20, 10, {
      warn_percent: 80,
      action: "block",
      validated: false,
    }).action,
    "warn"
  );
  assert.equal(
    evaluateQuota("users", 20, 10, {
      warn_percent: 80,
      action: "block",
      validated: true,
    }).action,
    "block"
  );
});

test("period keys scope usage and renew monthly", () => {
  assert.equal(quotaPeriodKey(new Date("2026-12-18T10:00:00Z")), "2026-12");
  assert.equal(quotaPeriodKey(new Date("2027-01-01T00:00:00Z")), "2027-01");
  assert.equal(isQuotaPeriodKey("2026-12"), true);
  assert.equal(isQuotaPeriodKey("2026-13"), false);
  assert.equal(isQuotaPeriodKey("12-2026"), false);
});

test("every metric has a defined tenant-scoped source", () => {
  for (const source of Object.values(QUOTA_SOURCES)) {
    assert.match(source, /tenant|plateforme/);
  }
  const route = readFileSync(
    "src/app/api/schools/[slug]/subscription/usage/route.ts",
    "utf8"
  );
  assert.match(route, /mesure_usage_plateforme_requise/);
  assert.match(route, /eq\("school_id", access\.school\.id\)/);
  assert.doesNotMatch(route, /\.upsert\(/);
  const sql = readFileSync(
    "supabase/migrations/20261227000019_quota_policies.sql",
    "utf8"
  );
  assert.match(sql, /check \(action <> 'block' or validated\)/);
});

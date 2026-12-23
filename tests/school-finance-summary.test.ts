import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const helper = readFileSync("src/lib/school-finance-summary.ts", "utf8");
const overview = readFileSync("src/app/api/schools/[slug]/overview/route.ts", "utf8");
// KPI relégués dans Rapports (#588) : la garde finance vit dans RoleKpiSection.
const dashboard = readFileSync("src/components/schools/RoleKpiSection.tsx", "utf8");

test("aggregate financial indicators require the caller to guard finance_read", () => {
  assert.match(overview, /roleCanAccess\(role,\s*"finance_read"\)/);
  assert.match(overview, /if \(canFinance\)[\s\S]*?getSchoolFinanceSummary\(access\)/);
  assert.match(dashboard, /roleCanAccess\(role,\s*"finance_read"\)/);
  assert.match(dashboard, /if \(canFinance\)[\s\S]*?getSchoolFinanceSummary\(access\)/);
});

test("aggregate helper uses a server-only scoped query and returns totals only", () => {
  assert.match(helper, /import "server-only"/);
  assert.match(helper, /createSupabaseAdmin\(\)/);
  assert.match(helper, /roleCanAccess\(access\.role,\s*"finance_read"\)/);
  assert.match(helper, /if \(!roleCanAccess\(access\.role,\s*"finance_read"\)\)/);
  assert.match(helper, /\.select\("id,montant_gnf"\)/);
  assert.match(helper, /\.is\("cancelled_at", null\)/);
  assert.match(helper, /missingColumn\(cancellationColumn\.error\)/);
  assert.match(helper, /\.eq\("school_id", schoolId\)/);
  assert.match(helper, /return \{[\s\S]*collected:[\s\S]*expenses:[\s\S]*paymentsCount:[\s\S]*scheduledFees:/);
  assert.doesNotMatch(helper, /\.select\("\*"/);
  assert.doesNotMatch(helper, /\.select\("[^"]*(?:nom|prenom|note|student_id|fee_id)/i);
});

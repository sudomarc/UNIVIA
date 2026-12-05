import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Routes that now use the unified entitlements guard for financial details
const studentDetailRoutes = [
  "src/app/api/scolarite/route.ts",
  "src/app/api/scolarite/reglements/route.ts",
  "src/app/api/scolarite/export/route.ts",
  "src/app/api/comptabilite/route.ts",
  "src/app/api/comptabilite/export/route.ts",
];

const financialWriteRoutes = [
  "src/app/api/scolarite/reglement/route.ts",
  "src/app/api/comptabilite/depense/route.ts",
];

test("legacy student financial detail endpoints use the entitlements guard with finance module + student_finance_read", () => {
  for (const path of studentDetailRoutes) {
    const source = readFileSync(path, "utf8");
    // Check for the new entitlements guard pattern
    assert.match(source, /checkEntitlements\(/, path + " must use checkEntitlements");
    assert.match(source, /requiredModule:\s*"finance"/, path + " must require finance module");
    assert.match(source, /requiredCapability:\s*"student_finance_read"/, path + " must require student_finance_read capability");
    // Must NOT use legacy patterns
    assert.doesNotMatch(source, /requireAdmin\(/, path + " must not authorize financial detail through legacy admin role");
    assert.doesNotMatch(source, /resolveLegacySchoolCapability\(request,\s*"student_finance_read"\)/, path + " must not use legacy resolver");
  }
});

test("legacy financial write endpoints use the entitlements guard with finance module + finance_write", () => {
  for (const path of financialWriteRoutes) {
    const source = readFileSync(path, "utf8");
    // Check for the new entitlements guard pattern
    assert.match(source, /checkEntitlements\(/, path + " must use checkEntitlements");
    assert.match(source, /requiredModule:\s*"finance"/, path + " must require finance module");
    assert.match(source, /requiredCapability:\s*"finance_write"/, path + " must require finance_write capability");
    // Must NOT use legacy patterns
    assert.doesNotMatch(source, /requireAdmin\(/, path + " must not authorize financial writes through legacy admin role");
    assert.doesNotMatch(source, /resolveLegacySchoolCapability\(request,\s*"finance_write"\)/, path + " must not use legacy resolver");
  }
});

test("legacy finance guard logic is now in entitlements-guard with proper tenant/membership/subscription checks", () => {
  const helper = readFileSync("src/lib/entitlements-guard.ts", "utf8");
  assert.match(helper, /checkEntitlements/);
  assert.match(helper, /school_memberships/);
  assert.match(helper, /school_subscriptions/);
  assert.match(helper, /school_entitlements/);
  assert.match(helper, /roleCanAccess/);
  assert.match(helper, /SubscriptionStatus/);
  assert.match(helper, /grace_period/);
});

test("entitlements guard retrieves student/class/fee lookup data only through tenant-filtered server-side queries", () => {
  for (const path of [
    "src/app/api/scolarite/route.ts",
    "src/app/api/scolarite/export/route.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    // Admin client with school_id filter (privileged read boundary)
    assert.match(source, /createSupabaseAdmin\(\)/, path + " must use the privileged read boundary");
    assert.match(source, /admin\s*\.from\("students"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    assert.match(source, /admin\s*\.from\("classes"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    assert.match(source, /admin\s*\.from\("fees"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    // Supabase client for payments with school_id filter
    assert.match(source, /admin\s*\.from\("payments"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
  }

  for (const path of [
    "src/app/api/scolarite/reglements/route.ts",
    "src/app/api/scolarite/reglement/route.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /createSupabaseAdmin\(\)/, path);
    assert.match(source, /admin\s*\.from\("students"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
  }
});

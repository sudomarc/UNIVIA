import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

test("legacy student financial detail endpoints require the accounting-only capability", () => {
  for (const path of studentDetailRoutes) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /resolveLegacySchoolCapability\(request,\s*"student_finance_read"\)/, path);
    assert.doesNotMatch(source, /requireAdmin\(/, path + " must not authorize financial detail through legacy admin role");
  }
});

test("legacy financial writes require the finance-write capability", () => {
  for (const path of financialWriteRoutes) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /resolveLegacySchoolCapability\(request,\s*"finance_write"\)/, path);
    assert.doesNotMatch(source, /requireAdmin\(/, path + " must not authorize financial writes through legacy admin role");
  }
});

test("legacy finance guard resolves the authenticated membership before checking capability", () => {
  const helper = readFileSync("src/lib/legacy-school-access.ts", "utf8");
  assert.match(helper, /resolveSignedInAccountWithStatus/);
  assert.match(helper, /if \(!account\.school\)/);
  assert.match(helper, /roleCanAccess\(account\.role, capability\)/);
  assert.match(helper, /account\.school\.id/);
});

test("legacy accountant views retrieve student/class/fee lookup data only through tenant-filtered server-side queries", () => {
  for (const path of [
    "src/app/api/scolarite/route.ts",
    "src/app/api/scolarite/export/route.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /createSupabaseAdmin\(\)/, path + " must use the privileged read boundary");
    assert.match(source, /admin\s*\.from\("students"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    assert.match(source, /admin\s*\.from\("classes"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    assert.match(source, /admin\s*\.from\("fees"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
    assert.match(source, /supabase\s*\.from\("payments"\)[\s\S]*?\.eq\("school_id", schoolId\)/, path);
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

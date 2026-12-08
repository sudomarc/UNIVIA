import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

function findRouteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findRouteFiles(path);
    return entry.isFile() && entry.name === "route.ts" ? [path] : [];
  });
}

test("every school tenant API route delegates to the shared entitlement guard", () => {
  const root = resolve(process.cwd(), "src/app/api/schools/[slug]");
  const routes = findRouteFiles(root);
  assert.ok(routes.length > 0, "tenant route tree must exist");
  const acceptedGuards = [
    "resolveSchoolAccessWithEntitlements",
    "authorizeAcademicRequest",
    "requireModuleAccess",
  ];
  const uncovered = routes.filter((path) => {
    const source = readFileSync(path, "utf8");
    return !acceptedGuards.some((guard) => source.includes(guard));
  }).map((path) => relative(process.cwd(), path));
  assert.deepEqual(uncovered, [], "Tenant routes without entitlement guard: " + uncovered.join(", "));
});

test("legacy global school operations use either the canonical guard or the legacy adapter", () => {
  const canonicalRoutes = [
    "src/app/api/attendance/route.ts",
    "src/app/api/cartes/qr/route.ts",
    "src/app/api/comptabilite/export/route.ts",
    "src/app/api/comptabilite/route.ts",
    "src/app/api/courses/route.ts",
    "src/app/api/dashboard/route.ts",
    "src/app/api/scan/context/route.ts",
    "src/app/api/scan/route.ts",
    "src/app/api/schools/[slug]/students/route.ts",
    "src/app/api/scolarite/export/route.ts",
    "src/app/api/scolarite/reglement/route.ts",
    "src/app/api/scolarite/reglements/route.ts",
    "src/app/api/scolarite/route.ts",
    "src/app/api/students/route.ts",
    "src/app/api/teachers/payroll/route.ts",
    "src/app/api/teachers/route.ts",
    "src/app/api/scolarite/frais/route.ts",
  ];
  for (const path of canonicalRoutes) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /requireModuleAccess|resolveLegacySchoolCapability|requireLegacyModuleAccess/, path);
  }

  const legacyAdapterRoutes = [
    "src/app/api/activity/route.ts",
    "src/app/api/comptabilite/depense/route.ts",
    "src/app/api/attendance/[id]/route.ts",
    "src/app/api/attendance/export/route.ts",
    "src/app/api/dashboard/export/route.ts",
    "src/app/api/teachers/[id]/route.ts",
    "src/app/api/teachers/[id]/activities/route.ts",
    "src/app/api/teachers/activities/[id]/route.ts",
    "src/app/api/students/[id]/route.ts",
    "src/app/api/students/import/route.ts",
    "src/app/api/courses/[id]/route.ts",
    "src/app/api/student-photos/signed-url/route.ts",
  ];
  for (const path of legacyAdapterRoutes) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /requireLegacyModuleAccess|resolveLegacySchoolCapability/, path);
  }
});

test("legacy finance authorization keeps the role, tenant and finance module checks", () => {
  const helper = readFileSync("src/lib/legacy-school-access.ts", "utf8");
  assert.match(helper, /roleCanAccess\(account\.role, capability\)/);
  assert.match(helper, /requireModuleAccess/);
  assert.match(helper, /expectedSchoolId:\s*account\.school\.id/);
  assert.match(helper, /requiredModule:\s*"finance"/);

  const detail = readFileSync("src/app/api/schools/[slug]/accounting/route.ts", "utf8");
  assert.match(detail, /student_finance_read/);
  const expenses = readFileSync("src/app/api/schools/[slug]/accounting/expenses/route.ts", "utf8");
  assert.match(expenses, /finance_write/);
});

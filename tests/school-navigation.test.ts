import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  getSchoolNavigation,
  getSchoolNavigationSections,
  isSchoolNavigationItemActive,
} from "../src/lib/school-navigation.ts";

const slug = "ucao";
const roles = ["director", "admin", "accountant", "registrar", "teacher", "admissions"] as const;

function routeFile(href: string): string {
  const prefix = "/" + slug + "/";
  assert.ok(href.startsWith(prefix), "school navigation must remain inside the resolved slug");
  const route = href.slice(prefix.length);
  assert.ok(route.length > 0 && !route.includes("#"));
  return "src/app/[slug]/" + route + "/page.tsx";
}

test("every school navigation destination is a real App Router page for each role", () => {
  for (const role of roles) {
    const navigation = getSchoolNavigation(slug, role);
    assert.ok(navigation.length > 0, role + " must have a landing destination");
    assert.equal(new Set(navigation.map((item) => item.href)).size, navigation.length, role + " has duplicate routes");

    for (const item of navigation) {
      assert.equal(item.href.includes("#"), false, role + " navigation must not simulate pages with anchors");
      const file = routeFile(item.href);
      assert.ok(existsSync(file), role + " destination " + item.href + " is missing " + file);
    }
  }
});

test("school navigation respects role capabilities", () => {
  const accountant = getSchoolNavigation(slug, "accountant");
  assert.deepEqual(accountant.map((item) => item.label), ["Vue générale", "Comptabilité", "Rapports", "Support"]);

  for (const role of ["director", "admin"] as const) {
    const labels = getSchoolNavigation(slug, role).map((item) => item.label);
    assert.ok(!labels.includes("Comptabilité"), role + " must not see individual accounting records");
    assert.ok(!labels.includes("Abonnement") && !labels.includes("Paramètres"), role + " keeps account utilities out of feature navigation");
  }

  const registrar = getSchoolNavigation(slug, "registrar");
  assert.ok(registrar.some((item) => item.label === "Cartes QR"));
  assert.ok(registrar.some((item) => item.label === "Élèves"));
  assert.ok(!registrar.some((item) => item.label === "Admissions"));
  assert.ok(!registrar.some((item) => item.label === "Structure LMD"));
  assert.ok(!registrar.some((item) => item.label === "Personnel"));

  const teacher = getSchoolNavigation(slug, "teacher");
  assert.deepEqual(teacher.map((item) => item.label), ["Vue générale", "Mon espace pédagogique", "Support"]);

  const admissions = getSchoolNavigation(slug, "admissions");
  assert.deepEqual(admissions.map((item) => item.label), ["Vue générale", "Support"]);
});

test("every school page resolves the requested membership and enforces server-side role rules", () => {
  const routePaths = new Set(
    roles.flatMap((role) => getSchoolNavigation(slug, role).map((item) => item.href))
  );

  for (const href of routePaths) {
    const source = readFileSync(routeFile(href), "utf8");
    assert.match(source, /resolveSchoolAccess/, href + " must resolve the requested tenant on the server");
    assert.match(source, /if\s*\(!result\.ok\)/, href + " must deny missing or invalid membership");
    assert.match(source, /redirect\(|notFound\(/, href + " must have a deliberate denied/not-found path");
  }

  assert.match(
    readFileSync("src/app/[slug]/accounting/page.tsx", "utf8"),
    /roleCanAccess\(access\.role,\s*"student_finance_read"\)/
  );
  for (const path of [
    "src/app/api/schools/[slug]/accounting/route.ts",
    "src/app/api/schools/[slug]/accounting/lookup/route.ts",
  ]) {
    assert.match(readFileSync(path, "utf8"), /roleCanAccess\(access\.role,\s*"student_finance_read"\)/, path + " must protect student-level financial details");
  }
  for (const href of ["/" + slug + "/students", "/" + slug + "/classes", "/" + slug + "/qr-cards"]) {
    assert.match(readFileSync(routeFile(href), "utf8"), /academic_write/);
  }
  assert.match(
    readFileSync("src/app/[slug]/attendance/page.tsx", "utf8"),
    /teacher_workspace/
  );
});

test("school shell exposes accessible route navigation and current page state", () => {
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  assert.match(shell, /aria-label="Navigation de l’établissement"/);
  assert.match(shell, /aria-current=\{active \? "page" : undefined\}/);
  assert.match(shell, /getSchoolNavigation\(slug, role\)/);
});

test("navigation highlights an exact page and its nested routes only", () => {
  assert.equal(isSchoolNavigationItemActive("/ucao/students", "/ucao/students"), true);
  assert.equal(isSchoolNavigationItemActive("/ucao/students/new", "/ucao/students"), true);
  assert.equal(isSchoolNavigationItemActive("/ucao/attendance", "/ucao/students"), false);
  assert.equal(isSchoolNavigationItemActive("/autre/students", "/ucao/students"), false);
});


test("school navigation sections group existing routes without changing role access", () => {
  const directorSections = getSchoolNavigationSections(slug, "director");
  assert.deepEqual(
    directorSections.map((section) => section.label),
    ["Pilotage", "Gestion académique", "Présences", "Administration", "Rapports", "Assistance"]
  );
  assert.deepEqual(
    directorSections.flatMap((section) => section.items.filter((item) => !item.disabled).map((item) => item.href)).sort(),
    getSchoolNavigation(slug, "director").map((item) => item.href).sort()
  );

  const accountantSections = getSchoolNavigationSections(slug, "accountant");
  assert.deepEqual(
    accountantSections.map((section) => section.label),
    ["Pilotage", "Finances", "Rapports", "Assistance"]
  );
  assert.ok(!accountantSections.some((section) =>
    section.items.some((item) => item.href.endsWith("/students") || item.href.endsWith("/admissions"))
  ));
  const academicSection = directorSections.find((section) => section.label === "Gestion académique");
  assert.ok(academicSection?.items.some((item) => item.label === "Admissions" && item.disabled));
  assert.ok(academicSection?.items.some((item) => item.label === "Scolarité" && item.disabled));

  assert.deepEqual(
    getSchoolNavigationSections(slug, "admissions").flatMap((section) => section.items.map((item) => item.href)),
    getSchoolNavigation(slug, "admissions").map((item) => item.href)
  );
});

test("sidebar keeps future modules disabled and account utilities out of feature navigation", () => {
 const all = getSchoolNavigationSections(slug, "director").flatMap((section) => section.items);
 assert.ok(all.some((item) => item.label === "Admissions" && item.disabled === true));
 assert.ok(all.some((item) => item.label === "Scolarité" && item.disabled === true));
 assert.ok(!all.some((item) => item.label.includes("LMD")));
 assert.ok(!all.some((item) => ["Notifications", "Abonnement", "Paramètres"].includes(item.label)));
 assert.ok(all.some((item) => item.label === "Administration personnelle"));
});

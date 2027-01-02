import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
  isSchoolNavigationItemActive,
  settingsSectionForRole,
  workspaceForPathname,
} from "../src/lib/school-navigation.ts";
import {
  buildCommandItems,
  searchCommandItems,
  studentCommandItems,
} from "../src/lib/command-palette.ts";
import { dedupeByHref, pinnedActions } from "../src/lib/resume.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";
import { createDemoState } from "../src/lib/demo-app-store.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * Audit incohérences navigation/commande (2027-01-02) : toute page
 * atteignable par un rôle est dans sa navigation, aucune entrée ne
 * boucle vers une redirection, la commande ne double pas les pages
 * et ses intentions profondes ouvrent la bonne sous-vue.
 */

const SLUG = "ecole-test";
const ROLES: SchoolRole[] = [
  "director", "admin", "accountant", "registrar",
  "teacher", "admissions", "attendance_agent",
];

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function baseHrefs(role: SchoolRole, pilotMode: boolean): string[] {
  return getSchoolNavigation(SLUG, role, pilotMode)
    .map((item) => item.href.split("?")[0])
    .sort();
}

/** Pages staff atteignables par rôle, d'après les gardes des pages. */
function reachablePages(role: SchoolRole, pilotMode: boolean): string[] {
  const postPilot = pilotMode ? [] : ["scolarite", "grades", "sessions"];
  const byRole: Record<SchoolRole, string[]> = {
    director: [
      "dashboard", ...postPilot, "admissions", "qr", "classes",
      "attendance", "timetable", "school-life", "academic-structure",
      "teachers/payroll", "team", "reports", "support",
    ],
    admin: [
      "dashboard", ...postPilot, "admissions", "qr", "classes",
      "attendance", "timetable", "school-life", "academic-structure",
      "teachers/payroll", "team", "reports", "support",
    ],
    registrar: [
      "dashboard", ...postPilot, "qr", "classes", "attendance",
      "timetable", "school-life", "reports", "support",
    ],
    accountant: ["dashboard", "accounting", "teachers/payroll", "reports", "support"],
    teacher: [
      "dashboard",
      ...(pilotMode ? [] : ["grades", "sessions"]),
      "school-life", "attendance", "reports", "support",
    ],
    // /dashboard redirige admissions vers /admissions : pas d'accueil
    // Aujourd'hui, Admissions est son écran d'arrivée.
    admissions: ["admissions", "reports", "support"],
    attendance_agent: ["dashboard", "attendance", "support"],
  };
  return byRole[role].map((route) => `/${SLUG}/${route}`).sort();
}

test("page atteignable => navigation, et réciproquement, tous rôles et modes", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      assert.deepEqual(
        baseHrefs(role, pilotMode),
        reachablePages(role, pilotMode),
        `${role} pilote=${pilotMode}`
      );
      for (const href of baseHrefs(role, pilotMode)) {
        const route = href.slice(SLUG.length + 2);
        assert.ok(
          existsSync(new URL(`../src/app/[slug]/${route}/page.tsx`, import.meta.url)),
          `${role} -> ${href} sans page`
        );
      }
    }
  }
});

test("gardes de page alignées : agent pointage, frais, admissions", () => {
  const attendance = read("src/app/[slug]/attendance/page.tsx");
  assert.match(attendance, /attendance_agent/);
  assert.match(attendance, /attendance_agent_assignments/);
  assert.match(attendance, /activeAssignedCourseIds/);

  const schoolLife = read("src/app/[slug]/school-life/page.tsx");
  assert.match(
    schoolLife,
    /access\.role === "attendance_agent"\) redirect\(`\/\$\{slug\}\/dashboard`\)/
  );

  const attendanceApi = read("src/app/api/schools/[slug]/attendance/route.ts");
  assert.match(attendanceApi, /attendance_agent/);
  assert.match(attendanceApi, /assignedCourseIds\.includes\(courseId\)/);

  const dashboard = read("src/app/[slug]/dashboard/page.tsx");
  assert.match(dashboard, /role === "admissions"\) redirect\(`\/\$\{slug\}\/admissions`\)/);
  assert.ok(
    !getSchoolNavigation(SLUG, "admissions").some((item) =>
      item.href.endsWith("/dashboard")
    )
  );
});

test("état courant et espace corrects : admissions, paie, équipe", () => {
  const admissionsWorkspaces = getSchoolWorkspaces(SLUG, "admissions", true);
  assert.equal(
    workspaceForPathname(admissionsWorkspaces, `/${SLUG}/admissions`)?.id,
    "academique"
  );
  const directorWorkspaces = getSchoolWorkspaces(SLUG, "director", true);
  assert.equal(
    workspaceForPathname(directorWorkspaces, `/${SLUG}/teachers/payroll`)?.id,
    "finances"
  );
  assert.equal(
    workspaceForPathname(directorWorkspaces, `/${SLUG}/settings`)?.id,
    "administration"
  );
  assert.ok(isSchoolNavigationItemActive(`/${SLUG}/settings`, `/${SLUG}/settings?section=licence`));
  assert.ok(isSchoolNavigationItemActive(`/${SLUG}/teachers/payroll`, `/${SLUG}/teachers/payroll`));
});

function commandFor(role: SchoolRole, pilotMode = true) {
  return buildCommandItems(
    [
      ...getSchoolNavigation(SLUG, role, pilotMode),
      ...getSchoolUtilityNavigation(SLUG, role),
      { href: `/${SLUG}/notifications`, label: "Notifications" },
    ],
    role
  );
}

test("commande : dédup intention/page, liens profonds, sections par rôle", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const items = commandFor(role, pilotMode);
      const intentionHrefs = new Set(
        items.filter((item) => item.kind === "intention").map((item) => item.href)
      );
      for (const page of items.filter((item) => item.kind === "page")) {
        assert.ok(
          !intentionHrefs.has(page.href),
          `${role} pilote=${pilotMode} page doublée ${page.href}`
        );
      }
      // Aucune cible hors navigation du rôle (chemin de base).
      const allowed = new Set([
        ...baseHrefs(role, pilotMode),
        ...getSchoolUtilityNavigation(SLUG, role).map((item) => item.href),
        `/${SLUG}/notifications`,
      ]);
      for (const item of items) {
        assert.ok(allowed.has(item.href.split("?")[0]), `${role} -> ${item.href}`);
      }
    }
  }

  const accountant = commandFor("accountant");
  assert.equal(
    searchCommandItems(accountant, "impayes")[0]?.href,
    `/${SLUG}/accounting?vue=a-traiter`
  );
  assert.equal(
    searchCommandItems(accountant, "encaisser")[0]?.href,
    `/${SLUG}/accounting?vue=operations`
  );
  assert.equal(
    searchCommandItems(accountant, "paie")[0]?.href,
    `/${SLUG}/teachers/payroll`
  );

  // Élèves en pilote -> QR ; hors pilote -> Scolarité.
  assert.equal(searchCommandItems(commandFor("registrar"), "élèves")[0]?.href, `/${SLUG}/qr`);
  assert.equal(
    searchCommandItems(commandFor("registrar", false), "élèves")[0]?.href,
    `/${SLUG}/scolarite`
  );

  // Scanner : libellé honnête, mot-clé conservé, agent vers Présences.
  const agentScan = searchCommandItems(commandFor("attendance_agent"), "scanner")[0];
  assert.equal(agentScan?.label, "Pointer une présence");
  assert.equal(agentScan?.href, `/${SLUG}/attendance`);

  // Paramètres : section du poste.
  const expectedSection: Record<SchoolRole, string> = {
    director: "etablissement",
    admin: "etablissement",
    accountant: "licence",
    registrar: "annee",
    teacher: "etablissement",
    admissions: "etablissement",
    attendance_agent: "etablissement",
  };
  for (const role of ROLES) {
    assert.equal(settingsSectionForRole(role), expectedSection[role], role);
    const hasSettings = ["director", "admin", "accountant", "registrar"].includes(role);
    assert.equal(
      searchCommandItems(commandFor(role), "paramètres")[0]?.href,
      hasSettings ? `/${SLUG}/settings?section=${expectedSection[role]}` : undefined,
      role
    );
  }

  // Notes en pilote : pas de promesse, ni intention ni fiche élève.
  assert.equal(searchCommandItems(commandFor("director"), "notes").length, 0);
  const pilotStudent = studentCommandItems(
    SLUG,
    [{ id: "eleve-1", label: "Aïcha Test", detail: "L1" }],
    "notes",
    true
  );
  assert.match(pilotStudent[0].hint, /Notes non disponibles pendant le pilote/);
  assert.match(pilotStudent[0].href, /segment=scolarite/);
});

test("reprise et épinglées : dédup href, intentions profondes, admissions visible", () => {
  const heads = dedupeByHref([
    { href: `/${SLUG}/admissions`, label: "Reprendre : Admissions" },
    { href: `/${SLUG}/admissions`, label: "Admissions" },
    { href: `/${SLUG}/reports`, label: "Rapports" },
  ]);
  assert.deepEqual(heads.map((item) => item.label), ["Reprendre : Admissions", "Rapports"]);

  const accountantPinned = pinnedActions(
    "accountant",
    getSchoolNavigation(SLUG, "accountant", true)
  );
  assert.equal(accountantPinned[0].href, `/${SLUG}/accounting?vue=operations`);
  assert.equal(accountantPinned[0].label, "Encaisser un paiement");

  const admissionsPinned = pinnedActions(
    "admissions",
    getSchoolNavigation(SLUG, "admissions", true)
  );
  assert.equal(admissionsPinned[0].href, `/${SLUG}/admissions`);

  const agentPinned = pinnedActions(
    "attendance_agent",
    getSchoolNavigation(SLUG, "attendance_agent", true)
  );
  assert.equal(agentPinned[0].href, `/${SLUG}/attendance`);

  for (const role of ROLES) {
    const pinned = pinnedActions(role, getSchoolNavigation(SLUG, role, true));
    assert.equal(new Set(pinned.map((item) => item.href)).size, pinned.length, role);
  }
});

test("démo : même navigation, pas d'extras divergents, écrans paie et emploi du temps", () => {
  const demo = read("src/components/demo/DemoApp.tsx");
  assert.doesNotMatch(demo, /extraNavigation/);
  assert.match(demo, /getSchoolNavigation\(DEMO_SLUG, actor, false\)/);
  assert.match(demo, /case "timetable":/);
  assert.match(demo, /case "teachers-payroll":/);

  const state = createDemoState();
  const payroll = handleDemoApi(
    state,
    "accountant",
    "GET",
    `/api/schools/etablissement-1/teachers/payroll?month=${state.today.slice(0, 7)}`,
    {}
  );
  assert.equal(payroll.status, 200);
  const rows = (payroll.json as { rows: unknown[] }).rows;
  assert.ok(Array.isArray(rows) && rows.length > 0);
  const denied = handleDemoApi(
    state,
    "teacher",
    "GET",
    `/api/schools/etablissement-1/teachers/payroll?month=${state.today.slice(0, 7)}`,
    {}
  );
  assert.equal(denied.status, 403);
});

test("code navigation mort supprimé : aucun appelant, aucune fonction", () => {
  const navigation = read("src/lib/school-navigation.ts");
  for (const dead of [
    "getSchoolNavigationSections",
    "searchSchoolNavigation",
    "splitDailyNavigation",
    "DAILY_NAV_MAX",
  ]) {
    assert.ok(!navigation.includes(dead), dead);
  }
});

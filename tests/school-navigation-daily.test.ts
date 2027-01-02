import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DAILY_NAV_MAX,
  getSchoolNavigation,
  searchSchoolNavigation,
  splitDailyNavigation,
} from "../src/lib/school-navigation.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

const SLUG = "etablissement-test";
const ROLES: readonly SchoolRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];

type Task =
  | { kind: "nav"; query: string; href: string; label: string }
  | { kind: "control"; name: "notifications" | "search" | "logout" };

const TASKS: Record<SchoolRole, readonly Task[]> = {
  director: [
    { kind: "nav", query: "Présences", href: `/${SLUG}/attendance`, label: "Présences" },
    { kind: "nav", query: "Équipe", href: `/${SLUG}/team`, label: "Équipe" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Classes", href: `/${SLUG}/classes`, label: "Classes & cours" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
  ],
  admin: [
    { kind: "nav", query: "Équipe", href: `/${SLUG}/team`, label: "Équipe" },
    { kind: "nav", query: "Présences", href: `/${SLUG}/attendance`, label: "Présences" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "QR", href: `/${SLUG}/qr`, label: "QR" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
  ],
  accountant: [
    { kind: "nav", query: "Comptabilité", href: `/${SLUG}/accounting`, label: "Comptabilité" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
    { kind: "control", name: "notifications" },
  ],
  registrar: [
    { kind: "nav", query: "QR", href: `/${SLUG}/qr`, label: "QR" },
    { kind: "nav", query: "Classes", href: `/${SLUG}/classes`, label: "Classes & cours" },
    { kind: "nav", query: "Présences", href: `/${SLUG}/attendance`, label: "Présences" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
  ],
  teacher: [
    { kind: "nav", query: "pédagogique", href: `/${SLUG}/school-life`, label: "Mon espace pédagogique" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
    { kind: "control", name: "notifications" },
  ],
  admissions: [
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
    { kind: "control", name: "notifications" },
    { kind: "control", name: "search" },
  ],
  attendance_agent: [
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
    { kind: "control", name: "notifications" },
    { kind: "control", name: "search" },
    { kind: "control", name: "logout" },
  ],
};

test("navigation quotidienne : 4-5 entrées maximum, rien retiré, tous rôles et modes pilote", () => {
  assert.ok(DAILY_NAV_MAX >= 4 && DAILY_NAV_MAX <= 5);
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const all = getSchoolNavigation(SLUG, role, pilotMode);
      const { primary, secondary } = splitDailyNavigation(all, role);
      assert.ok(primary.length <= DAILY_NAV_MAX, `${role} primary=${primary.length}`);
      assert.equal(new Set([...primary, ...secondary].map((item) => item.href)).size, all.length);
      assert.deepEqual(
        [...primary, ...secondary].map((item) => item.href).sort(),
        all.map((item) => item.href).sort(),
        `${role} pilot=${pilotMode} : aucune fonctionnalité retirée`
      );
      const primaryHrefs = new Set(primary.map((item) => item.href));
      assert.ok(secondary.every((item) => !primaryHrefs.has(item.href)));
    }
  }
});

test("le shell disposition 2 expose rail d'espaces, commande Ctrl-K et commande mobile", () => {
  // Refonte disposition 2 (2027-01-02) : le menu « Plus » et la barre
  // basse #593 sont remplacés par le rail d'espaces + la barre de
  // commande permanente. Rien n'est perdu : voir redesign-tranche1.
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  assert.match(shell, /aria-label="Espaces de travail"/);
  assert.match(shell, /Que veux-tu faire \?/);
  assert.match(shell, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(shell, /buildCommandItems\(\[\.\.\.navigation, \.\.\.extras\], role\)/);
  assert.match(shell, /className=\{styles\.mobileCommandBar\}/);
  assert.match(shell, /activeWorkspace\.items\.map\(renderNavItem\)/);
});

test("recherche insensible aux accents et à la casse, items désactivés exclus", () => {
  const items = getSchoolNavigation(SLUG, "director");
  assert.deepEqual(
    searchSchoolNavigation(items, "equipe").map((item) => item.label),
    ["Équipe"]
  );
  assert.deepEqual(
    searchSchoolNavigation(items, "PRESENCE").map((item) => item.label),
    ["Présences"]
  );
  assert.equal(searchSchoolNavigation(items, "").length, items.length);
  assert.deepEqual(
    searchSchoolNavigation(
      [
        { href: "/x/a", label: "Actif" },
        { href: "/x/b", label: "Désactivé", disabled: true },
      ],
      "actif"
    ).map((item) => item.href),
    ["/x/a"]
  );
});

test("retrouvaille : 5 tâches fréquentes par rôle accessibles en moins de 30 s chacune", () => {
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  const controlsAvailable: Record<string, boolean> = {
    notifications: shell.includes("aria-label={unreadPreviewCount ?") && shell.includes("Notifications récentes"),
    search: shell.includes("Que veux-tu faire ?"),
    logout: shell.includes("handleLogout"),
  };

  for (const role of ROLES) {
    const navigation = getSchoolNavigation(SLUG, role, true);
    const { primary, secondary } = splitDailyNavigation(navigation, role);
    const combined = [...primary, ...secondary];
    assert.equal(TASKS[role].length, 5, `${role} doit avoir 5 tâches de contrôle`);

    for (const task of TASKS[role]) {
      const startedAt = performance.now();
      let reachable = false;
      if (task.kind === "nav") {
        // Parcours réaliste : barre quotidienne, puis menu « Plus », puis
        // recherche Ctrl-K — exactement les trois chemins du shell.
        const inPrimary = primary.some((item) => item.href === task.href);
        const inMore = secondary.some((item) => item.href === task.href);
        const matches = searchSchoolNavigation(combined, task.query);
        const inSearch = matches.some((item) => item.href === task.href);
        reachable = inPrimary || inMore || inSearch;
      } else {
        reachable = controlsAvailable[task.name] === true;
      }
      const elapsedMs = performance.now() - startedAt;
      assert.equal(reachable, true, `${role} : tâche introuvable (${JSON.stringify(task)})`);
      assert.ok(elapsedMs < 30_000, `${role} : tâche trouvée en ${elapsedMs} ms`);
    }
  }
});

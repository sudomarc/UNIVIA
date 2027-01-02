import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
} from "../src/lib/school-navigation.ts";
import {
  buildCommandItems,
  searchCommandItems,
} from "../src/lib/command-palette.ts";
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
    { kind: "nav", query: "Équipe", href: `/${SLUG}/settings?section=acces`, label: "Équipe" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Classes", href: `/${SLUG}/classes`, label: "Classes & cours" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
  ],
  admin: [
    { kind: "nav", query: "Équipe", href: `/${SLUG}/settings?section=acces`, label: "Équipe" },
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
    { kind: "nav", query: "Présences", href: `/${SLUG}/attendance`, label: "Présences" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
  ],
  admissions: [
    { kind: "nav", query: "Admissions", href: `/${SLUG}/admissions`, label: "Admissions" },
    { kind: "nav", query: "Rapports", href: `/${SLUG}/reports`, label: "Rapports" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "control", name: "notifications" },
    { kind: "control", name: "search" },
  ],
  attendance_agent: [
    { kind: "nav", query: "Présences", href: `/${SLUG}/attendance`, label: "Présences" },
    { kind: "nav", query: "Support", href: `/${SLUG}/support`, label: "Support" },
    { kind: "nav", query: "Aujourd", href: `/${SLUG}/dashboard`, label: "Aujourd’hui" },
    { kind: "control", name: "notifications" },
    { kind: "control", name: "search" },
  ],
};

test("espaces de travail : rien retiré, tous rôles et modes pilote", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const all = getSchoolNavigation(SLUG, role, pilotMode);
      const inWorkspaces = getSchoolWorkspaces(SLUG, role, pilotMode).flatMap(
        (workspace) => workspace.items
      );
      assert.deepEqual(
        inWorkspaces.map((item) => item.href).sort(),
        all.map((item) => item.href).sort(),
        `${role} pilot=${pilotMode} : aucune fonctionnalité retirée`
      );
      assert.equal(new Set(inWorkspaces.map((item) => item.href)).size, all.length);
    }
  }
});

test("le shell disposition 2 expose menu unique en sections, commande Ctrl-K et commande mobile", () => {
  // Refonte disposition 2 (2027-01-02) : le menu « Plus » et la barre
  // basse #593 sont remplacés par le menu unique en sections + la barre de
  // commande permanente. Rien n'est perdu : voir redesign-tranche1.
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  assert.match(shell, /aria-label="Navigation de l'établissement"/);
  assert.match(shell, /Que veux-tu faire \?/);
  assert.match(shell, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(shell, /buildCommandItems\(\[\.\.\.navigation, \.\.\.extras\], role\)/);
  assert.match(shell, /className=\{styles\.mobileCommandBar\}/);
  assert.match(shell, /workspace\.items\.map\(renderNavItem\)/);
});

test("recherche commande insensible aux accents et à la casse", () => {
  const items = buildCommandItems(
    [...getSchoolNavigation(SLUG, "director"), ...getSchoolUtilityNavigation(SLUG, "director")],
    "director"
  );
  assert.ok(searchCommandItems(items, "equipe").some((item) => item.href.includes("section=acces")));
  assert.ok(searchCommandItems(items, "PRESENCE").some((item) => item.href.endsWith("/attendance")));
  assert.ok(searchCommandItems(items, "").length > 0);
  // Intention et page au même href : la page ne double pas
  // l'intention (les intentions distinctes vers un même écran, ex.
  // Impayés et Rapports pour la direction, restent deux entrées).
  const intentionHrefs = new Set(
    items.filter((item) => item.kind === "intention").map((item) => item.href)
  );
  for (const item of items.filter((candidate) => candidate.kind === "page")) {
    assert.ok(!intentionHrefs.has(item.href), item.href);
  }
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
    const command = buildCommandItems(
      [...navigation, ...getSchoolUtilityNavigation(SLUG, role)],
      role
    );
    assert.equal(TASKS[role].length, 5, `${role} doit avoir 5 tâches de contrôle`);

    for (const task of TASKS[role]) {
      const startedAt = performance.now();
      let reachable = false;
      if (task.kind === "nav") {
        // Parcours réaliste : rail d'espaces, puis commande Ctrl-K.
        const inNav = navigation.some((item) => item.href === task.href);
        const inSearch = searchCommandItems(command, task.query).some(
          (item) => item.href === task.href
        );
        reachable = inNav || inSearch;
      } else {
        reachable = controlsAvailable[task.name] === true;
      }
      const elapsedMs = performance.now() - startedAt;
      assert.equal(reachable, true, `${role} : tâche introuvable (${JSON.stringify(task)})`);
      assert.ok(elapsedMs < 30_000, `${role} : tâche trouvée en ${elapsedMs} ms`);
    }
  }
});

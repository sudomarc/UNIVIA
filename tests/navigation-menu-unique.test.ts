import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
} from "../src/lib/school-navigation.ts";
import { buildCommandItems } from "../src/lib/command-palette.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * Patrick 2027-01-02 : menus latéraux en doublon, entrées qui ne
 * mènent nulle part, endroits sans retour au dashboard.
 * Graphe complet : chaque entrée de chaque rôle, une seule fois,
 * vers une page réelle, retour accueil toujours présent.
 */
const ROLES: SchoolRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];
const SLUG = "ecole-test";

for (const pilotMode of [true, false]) {
  for (const role of ROLES) {
    test(`graphe navigation ${role} pilote=${pilotMode} : unique, réel, retour dashboard`, () => {
      const navigation = getSchoolNavigation(SLUG, role, pilotMode);
      const hrefs = navigation.map((item) => item.href);

      // Aucune entrée en doublon.
      assert.equal(new Set(hrefs).size, hrefs.length, hrefs.join(","));

      // Retour dashboard : première entrée = accueil du rôle.
      // Admissions : /dashboard le redirige, son accueil est Admissions.
      assert.equal(
        hrefs[0],
        role === "admissions"
          ? `/${SLUG}/admissions`
          : `/${SLUG}/dashboard`
      );

      // Chaque entrée mène à une page réelle de l'app.
      for (const href of hrefs) {
        const route = href.split("?")[0].replace(`/${SLUG}/`, "");
        assert.ok(
          existsSync(`src/app/[slug]/${route}/page.tsx`),
          `${role} -> ${href} sans page`
        );
      }

      // Les espaces partitionnent le menu : chaque entrée exactement
      // une fois, aucune perdue, aucune inventée.
      const workspaceHrefs = getSchoolWorkspaces(SLUG, role, pilotMode)
        .flatMap((workspace) => workspace.items.map((item) => item.href))
        .sort();
      assert.deepEqual(workspaceHrefs, [...hrefs].sort());

      // Commande alignée sur le menu : cibles du rôle uniquement,
      // identifiants uniques.
      const items = buildCommandItems(
        [
          ...navigation,
          ...getSchoolUtilityNavigation(SLUG, role),
          { href: `/${SLUG}/notifications`, label: "Notifications" },
        ],
        role
      );
      assert.equal(new Set(items.map((item) => item.id)).size, items.length);
      const allowed = new Set([
        ...hrefs,
        `/${SLUG}/account`,
        `/${SLUG}/settings`,
        `/${SLUG}/notifications`,
      ]);
      for (const item of items) {
        assert.ok(
          allowed.has(item.href.split("?")[0]),
          `${role} commande -> ${item.href} hors menu`
        );
      }
    });
  }
}

test("shell école : UN seul menu latéral, pas de rail + panneau", () => {
  const shell = readFileSync(
    "src/components/schools/SchoolShell.tsx",
    "utf8"
  );
  const css = readFileSync(
    "src/components/schools/SchoolShell.module.css",
    "utf8"
  );
  assert.equal(shell.match(/<aside/g)?.length, 1);
  assert.equal(shell.match(/<nav/g)?.length, 1);
  assert.doesNotMatch(shell, /railNav|workspacePanel|chooseWorkspace/);
  assert.doesNotMatch(css, /\.rail|\.workspacePanel/);
  // Mobile : burger + tiroir unique, commande en bas conservée.
  assert.match(shell, /aria-controls="univia-school-menu"/);
  assert.match(shell, /mobileCommandBar/);
  // Marque = retour dashboard.
  assert.match(shell, /aria-label="Accueil UNIVIA — tableau de bord"/);
});

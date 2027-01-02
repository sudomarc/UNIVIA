import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
} from "../src/lib/school-navigation.ts";
import { buildCommandItems, searchCommandItems } from "../src/lib/command-palette.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * Domicile unique (décision Patrick 2027-01-02) : chaque fonction a
 * exactement un domicile. Équipe = barre latérale (/team), jamais
 * dans Paramètres, aucun raccourci. Personnel = Mon compte.
 * Paramètres = réglages de l'établissement seulement.
 */
const SLUG = "ucao";
const ROLES: SchoolRole[] = [
  "director", "admin", "accountant", "registrar",
  "teacher", "admissions", "attendance_agent",
];
const read = (path: string) => readFileSync(path, "utf8");

test("domicile unique : zéro doublon barre latérale / utilitaires, 7 rôles", () => {
  for (const role of ROLES) {
    for (const pilot of [true, false]) {
      const nav = getSchoolNavigation(SLUG, role, pilot);
      const utility = getSchoolUtilityNavigation(SLUG, role);
      const all = [...nav, ...utility];
      const hrefs = all.map((item) => item.href);
      assert.equal(new Set(hrefs).size, hrefs.length, `${role} pilote=${pilot} : href en double`);
      const labels = all.map((item) => item.label);
      assert.equal(new Set(labels).size, labels.length, `${role} : libellé en double`);
      // Aucune entrée de la barre latérale ne pointe dans Paramètres.
      for (const item of nav) {
        assert.ok(!item.href.includes("/settings"), `${role} : ${item.label} pointe dans Paramètres`);
      }
      // Retour dashboard : Aujourd'hui en première entrée (admissions : Admissions).
      const workspaces = getSchoolWorkspaces(SLUG, role, pilot);
      const first = workspaces[0]?.items[0];
      assert.equal(
        first?.href,
        role === "admissions" ? `/${SLUG}/admissions` : `/${SLUG}/dashboard`,
        `${role} : accueil en première entrée`
      );
    }
  }
});

test("Équipe : barre latérale seulement, direction/administration, page réelle", () => {
  for (const role of ROLES) {
    const nav = getSchoolNavigation(SLUG, role);
    const equipe = nav.filter((item) => item.label === "Équipe");
    if (role === "director" || role === "admin") {
      assert.deepEqual(equipe.map((item) => item.href), [`/${SLUG}/team`], role);
    } else {
      assert.equal(equipe.length, 0, `${role} ne doit pas voir Équipe`);
    }
    const items = buildCommandItems(
      [...nav, ...getSchoolUtilityNavigation(SLUG, role)],
      role
    );
    const found = searchCommandItems(items, "equipe");
    if (role === "director" || role === "admin") {
      assert.ok(found.some((item) => item.href === `/${SLUG}/team`), `${role} : commande Équipe`);
      assert.ok(
        found.every((item) => !item.href.includes("/settings")),
        `${role} : commande Équipe ne doit pas mener dans Paramètres`
      );
    }
  }
  const teamPage = read("src/app/[slug]/team/page.tsx");
  assert.match(teamPage, /<TeamManager/);
  assert.doesNotMatch(teamPage, /redirect\(`\/\$\{slug\}\/settings/);
  const hub = read("src/components/schools/SettingsHub.tsx");
  assert.doesNotMatch(hub, /TeamManager|Personnes et accès|"acces"/);
});

test("personnel dans Mon compte, établissement dans Paramètres, aucun raccourci", () => {
  const hub = read("src/components/schools/SettingsHub.tsx");
  // Pas de section personnelle ni de raccourci vers un espace de travail.
  assert.doesNotMatch(hub, /ThemeSelector|NotificationPrefs|PasswordSheet/);
  assert.doesNotMatch(hub, /href=\{`\/\$\{slug\}\/(reports|qr|team)`\}/);
  const account = read("src/components/schools/AccountWorkspace.tsx");
  assert.match(account, /<ThemeSelector/);
  assert.match(account, /<NotificationPrefs \/>/);
  assert.match(account, /<PasswordSheet/);
  assert.doesNotMatch(account, /href=\{`\/\$\{slug\}\/settings/);
  // Paramètres seulement pour les rôles avec une section du hub.
  for (const role of ROLES) {
    const labels = getSchoolUtilityNavigation(SLUG, role).map((item) => item.label);
    const hasSettings = ["director", "admin", "accountant", "registrar"].includes(role);
    assert.deepEqual(labels, hasSettings ? ["Mon compte", "Paramètres"] : ["Mon compte"], role);
  }
});

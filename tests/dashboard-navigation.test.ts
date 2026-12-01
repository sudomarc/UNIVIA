import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getDashboardFilters,
  isDashboardViewEnabled,
  isDeveloperView,
  type DashboardView,
} from "../src/lib/dashboard-navigation.ts";

test("les sections financières sont activées lorsque leurs workflows sont disponibles", () => {
  assert.equal(isDashboardViewEnabled("scolarite"), true);
  assert.equal(isDashboardViewEnabled("comptabilite"), true);
});

test("les vues académiques communes restent accessibles", () => {
  const enabledViews: DashboardView[] = [
    "general",
    "absences",
    "classes",
    "cours",
    "eleves",
    "cartes",
    "gestion-eleves",
    "gestion-cours",
    "enseignants",
    "presences",
  ];

  for (const view of enabledViews) {
    assert.equal(isDashboardViewEnabled(view), true, `${view} doit rester accessible`);
  }
});

test("les filtres globaux sont limités aux vues qui les utilisent", () => {
  assert.deepEqual(getDashboardFilters("general"), ["date", "classe", "cours"]);
  assert.deepEqual(getDashboardFilters("absences"), ["date", "classe", "cours"]);
  assert.deepEqual(getDashboardFilters("classes"), ["date", "classe"]);
  assert.deepEqual(getDashboardFilters("cours"), ["date", "classe", "cours"]);
  assert.deepEqual(getDashboardFilters("eleves"), ["date", "classe", "cours"]);
  assert.deepEqual(getDashboardFilters("cartes"), ["classe"]);
  assert.deepEqual(getDashboardFilters("utilisateurs"), []);
  assert.deepEqual(getDashboardFilters("journal"), []);
  assert.deepEqual(getDashboardFilters("jeux-test"), []);
  assert.deepEqual(getDashboardFilters("parametres"), []);
  assert.deepEqual(getDashboardFilters("securite"), []);
  assert.deepEqual(getDashboardFilters("developpeur"), []);
});

test("les écrans développeur ne sont pas des écrans ADMIN", () => {
  assert.equal(isDeveloperView("developpeur"), true);
  assert.equal(isDeveloperView("utilisateurs"), true);
  assert.equal(isDeveloperView("journal"), true);
  assert.equal(isDeveloperView("jeux-test"), true);
  assert.equal(isDeveloperView("parametres"), true);
  assert.equal(isDeveloperView("general"), false);
  assert.equal(isDeveloperView("securite"), false);
});

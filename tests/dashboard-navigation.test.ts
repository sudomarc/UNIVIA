import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getDashboardFilters,
  isDashboardViewEnabled,
  isDashboardViewVisible,
  isDeveloperView,
  isPilotFrozenView,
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
    "qr",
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
  assert.deepEqual(getDashboardFilters("qr"), ["classe"]);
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

test("mode pilote : les modules gelés sont masqués de la navigation, pas supprimés", () => {
  const frozenViews: DashboardView[] = ["enseignants", "scolarite", "comptabilite"];

  for (const view of frozenViews) {
    assert.equal(isPilotFrozenView(view), true, `${view} doit être gelée pendant le pilote`);
    // Masquée en mode pilote, réaffichée hors mode pilote, toujours activée :
    // le gel conserve le code et les données, il ne supprime rien.
    assert.equal(isDashboardViewVisible(view, true), false, `${view} doit être masquée en mode pilote`);
    assert.equal(isDashboardViewVisible(view, false), true, `${view} doit réapparaître hors mode pilote`);
    assert.equal(isDashboardViewEnabled(view), true, `${view} reste activée pendant le gel`);
  }
});

test("mode pilote : tout le périmètre gardé reste visible", () => {
  const pilotViews: DashboardView[] = [
    "general",
    "absences",
    "classes",
    "cours",
    "qr",
    "gestion-eleves",
    "gestion-cours",
    "presences",
  ];

  for (const view of pilotViews) {
    assert.equal(isPilotFrozenView(view), false, `${view} fait partie du périmètre pilote`);
    assert.equal(isDashboardViewVisible(view, true), true, `${view} doit rester visible en mode pilote`);
  }
});

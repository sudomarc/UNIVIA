import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";
import { createDemoState, DEMO_SLUG } from "../src/lib/demo-app-store.ts";
import {
  getSchoolUtilityNavigation,
  schoolBreadcrumbLabel,
} from "../src/lib/school-navigation.ts";

const read = (path: string) => readFileSync(path, "utf8");
const hub = read("src/components/schools/SettingsHub.tsx");
const shared = read("src/components/schools/SettingsShared.tsx");
const account = read("src/components/schools/AccountWorkspace.tsx");
const shell = read("src/components/schools/SchoolShell.tsx");
const demoApp = read("src/components/demo/DemoApp.tsx");

test("hub : sections ancrées, bandeau d'état et feuilles de modification", () => {
  for (const id of [
    "etablissement",
    "annee",
    "licence",
    "donnees",
    "securite",
    "localisation",
    "serveur-local",
  ]) {
    assert.match(hub, new RegExp(`id="${id}"`), `section ${id}`);
  }
  for (const label of ["Licence", "Synchronisation", "Sauvegarde"]) {
    assert.match(hub, new RegExp(`label: "${label}"`), `bandeau ${label}`);
  }
  assert.match(hub, /jours restants/);
  assert.match(hub, /Période de grâce/);
  // Tap = feuille (Modal) pour profil, année, localisation.
  assert.match(hub, /<ProfileSheet/);
  assert.match(hub, /<YearSheet/);
  assert.match(hub, /<LocalizationSheet/);
  assert.match(shared, /<Modal/);
  // État modifié/non enregistré clair dans les feuilles.
  assert.match(hub, /Modifications non enregistrées/);
  assert.match(shared, /Modifications non enregistrées/);
  // ?section= : ouvre directement la section demandée.
  assert.match(hub, /initialSection/);
  assert.match(hub, /sectionHighlighted|highlight ===/);
  // Niveau produit Apple : colonne de sections, détail, recherche réelle.
  assert.match(hub, /styles\.sidebar/);
  assert.match(hub, /styles\.detail/);
  assert.match(hub, /Rechercher un réglage/);
  assert.match(hub, /matchingSections/);
  assert.match(hub, /matchingSettings/);
  assert.match(hub, /styles\.summaryCard/);
  assert.match(hub, /styles\.toast/);
  assert.match(shared, /SettingsIcon/);
  const css = read("src/components/schools/SettingsHub.module.css");
  assert.match(css, /grid-template-columns: 288px/);
  assert.match(css, /left: 62px/); // séparateurs inset après l'icône
  assert.match(css, /prefers-reduced-motion/);
});

test("hub : rôles, abonnement intégré, licence lecture seule, aucune Équipe", () => {
  assert.match(hub, /const canManage = role === "director" \|\| role === "admin"/);
  assert.match(hub, /showLicence = canManage \|\| role === "accountant"/);
  assert.match(hub, /canEditYear = canManage \|\| role === "registrar"/);
  assert.doesNotMatch(hub, /TeamManager|Personnes et accès/);
  assert.match(hub, /<SubscriptionWorkspace slug=\{slug\} embedded \/>/);
  assert.match(hub, /Lecture seule : l’activation et le renouvellement se font côté Carbone/);
  // Aucune mutation de licence depuis le hub.
  assert.doesNotMatch(hub, /licence\/(activate|renew)|settings\/licence/);
  // Persistance via les API du contrat.
  assert.match(hub, /settings\/hub/);
  assert.match(hub, /settings\/profile/);
  assert.match(hub, /settings\/audit/);
  assert.match(hub, /academic-years/);
  assert.match(shared, /\/api\/notifications\/preferences/);
  assert.match(shared, /\/api\/auth\/password/);
  // Honnêteté canaux simulés.
  assert.match(shared, /simulés : aucun message réel ne part/);
});

test("hub : localisation lisible, aperçu, défauts Guinée, pas de codes en face", () => {
  assert.match(shared, /"fr-FR": "Français"/);
  assert.match(shared, /"Africa\/Conakry": "Conakry \(Guinée\)"/);
  assert.match(shared, /GNF: "Franc guinéen \(FG\)"/);
  assert.match(hub, /Aperçu/);
  assert.match(hub, /31\/12\/2026 \(jour\/mois\/année\)/);
  // Les lignes affichent des libellés, pas les codes techniques.
  assert.match(hub, /value=\{localeLabel\(localization\.locale\)\}/);
  assert.match(hub, /CURRENCY_LABEL\[localization\.currency_code\]/);
  assert.match(hub, /TIMEZONE_LABEL\[localization\.timezone\]/);
});

test("hub : serveur local seulement en contexte desktop/local ou démo", () => {
  assert.match(hub, /__TAURI_INTERNALS__/);
  assert.match(hub, /hostname === "localhost"/);
  assert.match(hub, /\.well-known\/univia\/health/);
  assert.match(hub, /Serveur de l’établissement \(démo\)/);
});

test("pages : garde de rôle settings, Mon compte staff, Équipe page réelle", () => {
  const settingsPage = read("src/app/[slug]/settings/page.tsx");
  // Le hub ne contient que les réglages établissement du rôle ;
  // les rôles sans section sont renvoyés vers Mon compte.
  assert.match(settingsPage, /redirect\(`\/\$\{slug\}\/account`\)/);
  assert.match(settingsPage, /<SettingsHub/);
  const accountPage = read("src/app/[slug]/account/page.tsx");
  assert.match(accountPage, /resolveSchoolAccess/);
  assert.match(accountPage, /<AccountWorkspace/);
  const teamPage = read("src/app/[slug]/team/page.tsx");
  assert.match(teamPage, /<TeamManager/);
  assert.doesNotMatch(teamPage, /settings\?section=acces/);
  assert.match(read("src/app/[slug]/subscription/page.tsx"), /settings\?section=licence/);
  // Mon compte : profil, mot de passe, notifications, langue lisible.
  assert.match(account, /Mot de passe/);
  assert.match(account, /<NotificationPrefs \/>/);
  assert.match(account, /localeLabel\(locale\)/);
});

test("shell : menu compte fusionné, fil d'Ariane, recherche Paramètres/Mon compte", () => {
  assert.match(shell, />Mon compte<\/Link>/);
  assert.match(shell, />Paramètres<\/Link>/);
  assert.doesNotMatch(shell, />Comptes<\/Link>/);
  assert.doesNotMatch(shell, />Abonnement<\/Link>/);
  assert.match(shell, /schoolBreadcrumbLabel\(pathname\)/);
  assert.match(shell, /getSchoolUtilityNavigation\(slug, role\)/);

  assert.deepEqual(
    getSchoolUtilityNavigation("ucao", "teacher").map((item) => item.label),
    ["Mon compte"]
  );
  assert.deepEqual(
    getSchoolUtilityNavigation("ucao", "accountant").map((item) => item.label),
    ["Mon compte", "Paramètres"]
  );
  assert.deepEqual(
    getSchoolUtilityNavigation("ucao", "attendance_agent").map((item) => item.label),
    ["Mon compte"]
  );
  assert.equal(schoolBreadcrumbLabel("/ucao/settings"), "Paramètres");
  assert.equal(schoolBreadcrumbLabel("/ucao/account"), "Mon compte");
  assert.equal(schoolBreadcrumbLabel("/ucao/team"), "Équipe");
  assert.equal(schoolBreadcrumbLabel("/ucao/subscription"), "Paramètres");
  assert.equal(schoolBreadcrumbLabel("/ucao/notifications"), "Notifications");
  assert.equal(schoolBreadcrumbLabel("/ucao/dashboard"), null);
});

test("TeamManager : attendance_agent libellé et option d'invitation", () => {
  const team = read("src/components/schools/TeamManager.tsx");
  assert.match(team, /attendance_agent: "Agent de pointage"/);
  assert.match(team, /"admissions", "attendance_agent"\]/);
  assert.match(team, /ROLE_LABEL\[member\.role\] \?\? member\.role/);
});

test("démo : hub et Mon compte rendus, écrans autorisés par rôle", () => {
  assert.match(demoApp, /<SettingsHub/);
  assert.match(demoApp, /buildDemoSettingsHubData\(state\)/);
  assert.match(demoApp, /<AccountWorkspace/);
  assert.match(demoApp, /getSchoolUtilityNavigation\(DEMO_SLUG, actor\)/);
  // Écrans autorisés dérivés de la navigation réelle du rôle, plus
  // les utilitaires du shell (hub filtré par rôle, comme l'app).
  assert.match(demoApp, /getSchoolNavigation\(DEMO_SLUG, actor, false\)/);
  // Équipe = écran propre en démo comme dans l'app ; subscription = hub licence.
  assert.match(demoApp, /case "team":/);
  assert.doesNotMatch(demoApp, /"acces"/);
  assert.match(demoApp, /screen === "subscription" \? "licence"/);
});

function api(
  state: ReturnType<typeof createDemoState>,
  actor: Parameters<typeof handleDemoApi>[1],
  method: string,
  path: string,
  body: Record<string, unknown> = {}
) {
  return handleDemoApi(state, actor, method, path, body);
}
const json = (result: ReturnType<typeof handleDemoApi>) =>
  result.json as Record<string, never>;

test("démo API : hub gardé par rôle, audit director/admin seulement", () => {
  const state = createDemoState();
  const director = api(state, "director", "GET", `/api/schools/${DEMO_SLUG}/settings/hub`);
  assert.equal(director.status, 200);
  const hubData = json(director) as unknown as {
    school: { name: string };
    localization: { locale: string; currency_code: string };
    academic: { currentYear: { label: string } | null };
    status: { licence: { state: string; daysRemaining: number } };
    audit: unknown[];
  };
  assert.ok(hubData.school.name.length > 0);
  assert.equal(hubData.localization.locale, "fr-FR");
  assert.equal(hubData.localization.currency_code, "GNF");
  assert.equal(hubData.academic.currentYear?.label, "2026-2027");
  assert.equal(hubData.status.licence.state, "active");
  assert.ok(hubData.audit.length > 0);

  const accountant = api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/settings/hub`);
  assert.equal(accountant.status, 200);
  assert.deepEqual((json(accountant) as unknown as { audit: unknown[] }).audit, []);
  assert.equal(api(state, "registrar", "GET", `/api/schools/${DEMO_SLUG}/settings/hub`).status, 200);
  assert.equal(api(state, "teacher", "GET", `/api/schools/${DEMO_SLUG}/settings/hub`).status, 403);
  assert.equal(api(state, "student", "GET", `/api/schools/${DEMO_SLUG}/settings/hub`).status, 403);
  assert.equal(api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/settings/audit`).status, 403);
  assert.equal(api(state, "director", "GET", `/api/schools/${DEMO_SLUG}/settings/audit`).status, 200);
});

test("démo API : profil et localisation persistés, écriture director/admin seulement", () => {
  const state = createDemoState();
  const patch = api(state, "director", "PATCH", `/api/schools/${DEMO_SLUG}/settings/profile`, {
    name: "Institut Démo Renommé",
    contact_email: "contact@institut.test",
    phone: "+224 622 00 00 00",
  });
  assert.equal(patch.status, 200);
  assert.equal(state.schoolProfile.name, "Institut Démo Renommé");
  assert.equal(
    api(state, "accountant", "PATCH", `/api/schools/${DEMO_SLUG}/settings/profile`, { name: "Xx" }).status,
    403
  );
  assert.equal(
    api(state, "teacher", "PATCH", `/api/schools/${DEMO_SLUG}/settings/profile`, { name: "Xx" }).status,
    403
  );

  const put = api(state, "admin", "PUT", `/api/schools/${DEMO_SLUG}/settings`, {
    timezone: "Africa/Conakry",
    locale: "fr-FR",
    currency_code: "GNF",
    date_format: "DD/MM/YYYY",
    time_format: "HH:mm",
    datetime_format: "DD/MM/YYYY HH:mm",
    number_format: "fr-FR",
    week_start: 1,
  });
  assert.equal(put.status, 200);
  const settings = (json(put) as unknown as { settings: Record<string, unknown> }).settings;
  assert.equal(settings.locale, "fr-FR");
  assert.equal(settings.date_format, "DD/MM/YYYY");
  assert.equal(settings.currency_symbol, "FG");
  // Valeurs invalides refusées (ancien bug démo fr-GN / dd/MM/yyyy).
  assert.equal(
    api(state, "director", "PUT", `/api/schools/${DEMO_SLUG}/settings`, { locale: "fr-GN" }).status,
    400
  );
  assert.equal(api(state, "registrar", "PUT", `/api/schools/${DEMO_SLUG}/settings`, { locale: "fr-FR" }).status, 403);
  const get = api(state, "director", "GET", `/api/schools/${DEMO_SLUG}/settings`);
  assert.equal(get.status, 200);
  assert.equal(api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/settings`).status, 403);
});

test("démo API : année scolaire créée et définie en cours par academic_write", () => {
  const state = createDemoState();
  const created = api(state, "registrar", "POST", `/api/schools/${DEMO_SLUG}/academic-years`, {
    label: "2027-2028",
    start_date: "2027-10-01",
    end_date: "2028-07-31",
    is_current: true,
  });
  assert.equal(created.status, 201);
  assert.equal(state.academicYears.filter((row) => row.label === "2027-2028").length, 1);
  assert.equal(state.academicYears.find((row) => row.is_current)?.label, "2027-2028");
  assert.equal(
    api(state, "accountant", "POST", `/api/schools/${DEMO_SLUG}/academic-years`, {
      label: "2028-2029",
      start_date: "2028-10-01",
      end_date: "2029-07-31",
    }).status,
    403
  );
  const previous = state.academicYears.find((row) => row.label === "2026-2027");
  assert.ok(previous);
  const back = api(
    state,
    "director",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/academic-years/${previous.id}`,
    { is_current: true }
  );
  assert.equal(back.status, 200);
  assert.equal(state.academicYears.find((row) => row.is_current)?.label, "2026-2027");
});

test("démo API : membres, abonnement et mot de passe gardés par rôle", () => {
  const state = createDemoState();
  assert.equal(api(state, "director", "GET", `/api/schools/${DEMO_SLUG}/members`).status, 200);
  assert.equal(api(state, "teacher", "GET", `/api/schools/${DEMO_SLUG}/members`).status, 403);
  assert.equal(
    api(state, "registrar", "POST", `/api/schools/${DEMO_SLUG}/members`, {
      email: "x@demo1.univia.test",
      full_name: "X",
      role: "attendance_agent",
    }).status,
    403
  );
  const invited = api(state, "director", "POST", `/api/schools/${DEMO_SLUG}/members`, {
    email: "pointage2@demo1.univia.test",
    full_name: "Agent Démo",
    role: "attendance_agent",
  });
  assert.equal(invited.status, 201);

  assert.equal(api(state, "accountant", "GET", `/api/schools/${DEMO_SLUG}/subscription`).status, 200);
  assert.equal(api(state, "teacher", "GET", `/api/schools/${DEMO_SLUG}/subscription`).status, 403);
  assert.equal(api(state, "registrar", "GET", `/api/schools/${DEMO_SLUG}/subscription`).status, 403);

  assert.equal(api(state, "teacher", "POST", "/api/auth/password", {}).status, 200);
  assert.equal(api(state, "attendance_agent", "POST", "/api/auth/password", {}).status, 200);
  assert.equal(api(state, "student", "POST", "/api/auth/password", {}).status, 403);
  assert.equal(api(state, "guardian", "POST", "/api/auth/password", {}).status, 403);
  assert.equal(api(state, "candidate", "POST", "/api/auth/password", {}).status, 403);
});

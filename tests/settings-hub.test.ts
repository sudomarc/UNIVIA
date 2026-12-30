import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  canManageSettings,
  freshnessStatus,
  licenceStatus,
  validateSchoolProfileInput,
  LICENCE_GRACE_DAYS,
  SETTINGS_HUB_STAFF_ROLES,
} from "../src/lib/settings-hub.ts";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const NOW = new Date("2026-12-30T12:00:00Z");
const daysFromNow = (days: number) =>
  new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

test("licenceStatus : active avant échéance, jours restants positifs", () => {
  const status = licenceStatus(daysFromNow(40), LICENCE_GRACE_DAYS, NOW);
  assert.equal(status.state, "active");
  assert.equal(status.daysRemaining, 40);
  assert.equal(status.graceDays, 30);
});

test("licenceStatus : grâce après échéance, expirée après la grâce", () => {
  const grace = licenceStatus(daysFromNow(-5), 30, NOW);
  assert.equal(grace.state, "grace");
  assert.equal(grace.daysRemaining, -5);

  const expired = licenceStatus(daysFromNow(-31), 30, NOW);
  assert.equal(expired.state, "expired");
  assert.equal(expired.daysRemaining, -31);
});

test("licenceStatus : aucune licence = none, date illisible = unknown", () => {
  assert.deepEqual(licenceStatus(null, 30, NOW), {
    state: "none",
    daysRemaining: null,
    expiresAt: null,
    graceDays: 30,
  });
  assert.equal(licenceStatus(undefined, 30, NOW).state, "none");
  assert.equal(licenceStatus("pas-une-date", 30, NOW).state, "unknown");
});

test("licenceStatus : grâce d'abonnement personnalisée respectée", () => {
  assert.equal(licenceStatus(daysFromNow(-5), 7, NOW).state, "grace");
  assert.equal(licenceStatus(daysFromNow(-10), 7, NOW).state, "expired");
});

test("freshnessStatus : ok ≤ 48 h, stale au-delà, never/unknown honnêtes", () => {
  const hoursAgo = (hours: number) =>
    new Date(NOW.getTime() - hours * 60 * 60 * 1000).toISOString();
  assert.equal(freshnessStatus(hoursAgo(2), NOW).state, "ok");
  assert.equal(freshnessStatus(hoursAgo(48), NOW).state, "ok");
  assert.equal(freshnessStatus(hoursAgo(49), NOW).state, "stale");
  assert.deepEqual(freshnessStatus(null, NOW), { state: "never", lastAt: null });
  assert.equal(freshnessStatus("nimporte-quoi", NOW).state, "unknown");
});

test("canManageSettings : director/admin seulement", () => {
  assert.ok(canManageSettings("director"));
  assert.ok(canManageSettings("admin"));
  for (const role of ["accountant", "registrar", "teacher", "admissions", "attendance_agent", "student", "dev", null, undefined]) {
    assert.ok(!canManageSettings(role), `rôle ${String(role)} ne doit pas gérer les paramètres`);
  }
});

test("rôles staff du hub : les 7 rôles, ni élève ni parent", () => {
  assert.deepEqual([...SETTINGS_HUB_STAFF_ROLES], [
    "director",
    "admin",
    "accountant",
    "registrar",
    "teacher",
    "admissions",
    "attendance_agent",
  ]);
});

test("validateSchoolProfileInput : champs valides normalisés, vide = null", () => {
  const patch = validateSchoolProfileInput({
    name: "  Institut Horizon  ",
    contact_email: "contact@exemple.gn",
    phone: "+224 620 00 00 00",
    address: "",
    website: "https://exemple.gn",
    logo_url: null,
  });
  assert.deepEqual(patch, {
    name: "Institut Horizon",
    contact_email: "contact@exemple.gn",
    phone: "+224 620 00 00 00",
    address: null,
    website: "https://exemple.gn/",
    logo_url: null,
  });
});

test("validateSchoolProfileInput : rejette email/URL/nom invalides et slug", () => {
  assert.equal(validateSchoolProfileInput({ contact_email: "pas-un-email" }), null);
  assert.equal(validateSchoolProfileInput({ website: "javascript:alert(1)" }), null);
  assert.equal(validateSchoolProfileInput({ logo_url: "ftp://exemple.gn/logo.png" }), null);
  assert.equal(validateSchoolProfileInput({ name: "x" }), null);
  assert.equal(validateSchoolProfileInput({ phone: "abc" }), null);
  assert.equal(validateSchoolProfileInput("texte"), null);
  assert.equal(validateSchoolProfileInput(null), null);
  // slug/status ne font pas partie du contrat : ignorés, jamais appliqués.
  assert.deepEqual(validateSchoolProfileInput({ slug: "autre", status: "suspended" }), {});
});

test("hub GET : staff via resolveSchoolAccess, audit director/admin, aucun verrou abonnement", () => {
  const route = read("src/app/api/schools/[slug]/settings/hub/route.ts");
  assert.match(route, /resolveSchoolAccess/);
  assert.match(route, /canManageSettings\(access\.role\)/);
  assert.doesNotMatch(route, /requireModuleAccess|requireActiveSubscription|entitlements/);
  // Sync : service_role serveur, seule colonne last_sync_at, scopée à l'école.
  assert.match(route, /createSupabaseAdmin/);
  assert.match(route, /\.select\("last_sync_at"\)/);
  assert.match(route, /access\.school\.id/);
  // Sauvegarde cloud inconnue, jamais un faux ok.
  assert.match(route, /backup: \{ state: "unknown", lastBackupAt: null \}/);
});

test("profil PATCH : director/admin, propre école, aucun verrou abonnement", () => {
  const route = read("src/app/api/schools/[slug]/settings/profile/route.ts");
  assert.match(route, /canManageSettings\(access\.role\)/);
  assert.match(route, /permission_parametres_requise/);
  assert.match(route, /\.eq\("id", access\.school\.id\)/);
  assert.match(route, /validateSchoolProfileInput/);
  assert.doesNotMatch(route, /requireModuleAccess|requireActiveSubscription/);
});

test("audit GET : director/admin, synthèse scopée école, limite 20", () => {
  const route = read("src/app/api/schools/[slug]/settings/audit/route.ts");
  assert.match(route, /canManageSettings\(access\.role\)/);
  assert.doesNotMatch(route, /requireModuleAccess|requireActiveSubscription/);
  const query = read("src/app/api/schools/[slug]/settings/audit-query.ts");
  assert.match(query, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(query, /\.limit\(limit\)/);
  assert.match(query, /\.select\("id,action,created_at,actor_role,entity_table"\)/);
});

test("localisation GET/PUT : plus de verrou entitlement, rôle écriture conservé", () => {
  const route = read("src/app/api/schools/[slug]/settings/route.ts");
  assert.doesNotMatch(route, /requireModuleAccessFromSchoolAccess/);
  assert.match(route, /canManageSettings\(access\.role\)/);
  assert.match(route, /permission_parametres_requise/);
});

test("mot de passe : tout membre staff actif, élèves/parents refusés", () => {
  const route = read("src/app/api/auth/password/route.ts");
  assert.doesNotMatch(route, /requireAdmin/);
  assert.match(route, /resolveSignedInAccount/);
  // isSchoolRole exclut student/dev ; account.school exclut legacy admin
  // et les comptes sans membership (élèves via lien, parents sans lien).
  assert.match(route, /isSchoolRole\(account\.role\)/);
  assert.match(route, /!account\.school/);
  // Garde-fous conservés : mot de passe actuel revérifié, rate limit, anti-fuite.
  assert.match(route, /signInWithPassword/);
  assert.match(route, /applyRateLimit/);
  assert.match(route, /leakedPassword/);
});

test("migration profil : colonnes nullable, policy director/admin propre école, non appliquée", () => {
  const migration = read(
    "supabase/migrations/20270103000000_settings_hub_school_profile.sql"
  );
  for (const column of ["contact_email", "phone", "address", "website", "logo_url"]) {
    assert.match(migration, new RegExp(`add column if not exists ${column}`));
  }
  assert.match(migration, /for update to authenticated/);
  assert.match(migration, /private\.current_school_id\(\)/);
  assert.match(migration, /\('director', 'admin'\)/);
  assert.match(migration, /NON APPLIQUÉE EN PRODUCTION/);
  assert.match(migration, /autorisation explicite de\s*\n-- Patrick/);
});

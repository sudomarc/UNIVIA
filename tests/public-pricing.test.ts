import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ANNUAL_LICENSE,
  ANNUAL_LICENSE_PRICE_GNF,
  annualLicensePriceLabel,
  formatGnfAmount,
  publicPricingSummary,
} from "../src/lib/public-pricing.ts";
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  normalizeWhatsAppNumber,
  whatsAppContactConfigured,
} from "../src/lib/whatsapp-contact.ts";
import {
  FREE_TRIAL_DURATION_DAYS,
  startFreeTrial,
  validateTrialSignup,
  type TrialRepository,
} from "../src/lib/trial-signup.ts";

function memoryTrialRepo(): TrialRepository & {
  schools: Array<{ id: string; name: string; slug: string }>;
  subscriptions: Array<Record<string, unknown>>;
  entitlements: Array<Record<string, unknown>>;
  invites: Array<{ school_id: string; email: string; trial_end: string }>;
  rolledBack: string[];
} {
  const state = {
    schools: [] as Array<{ id: string; name: string; slug: string }>,
    subscriptions: [] as Array<Record<string, unknown>>,
    entitlements: [] as Array<Record<string, unknown>>,
    invites: [] as Array<{ school_id: string; email: string; trial_end: string }>,
    rolledBack: [] as string[],
    slugExists: (slug: string) => state.schools.some((school) => school.slug === slug),
    createSchool: (school: { id: string; name: string; slug: string }) => {
      state.schools.push({ id: school.id, name: school.name, slug: school.slug });
    },
    createTrialSubscription: (subscription: Record<string, unknown>) => {
      state.subscriptions.push(subscription);
    },
    createTrialEntitlements: (entitlements: Record<string, unknown>) => {
      state.entitlements.push(entitlements);
    },
    createDirectorAccess: (input: { school_id: string; school_slug: string; email: string; trial_end: string }) => {
      state.invites.push(input);
      return { invitation_sent: true as const };
    },
    rollback: (schoolId: string) => {
      state.rolledBack.push(schoolId);
    },
  };
  return state;
}

test("prix public : 2 000 000 GNF par an décidé par Patrick, sans toucher aux plans non vendables", () => {
  assert.equal(ANNUAL_LICENSE.price_gnf, 2_000_000);
  assert.equal(ANNUAL_LICENSE.currency, "GNF");
  assert.equal(ANNUAL_LICENSE.schools_per_license, 1);
  // Décision Patrick 2026-12-30 (#208) : définitif pour le pilote.
  assert.equal(ANNUAL_LICENSE.provisional, false);
  assert.equal(ANNUAL_LICENSE.status, "definitif_pilote");
  assert.equal(ANNUAL_LICENSE.confirmed_on, "2026-12-30");
  assert.match(ANNUAL_LICENSE.decided_by, /Patrick/);
  assert.equal(formatGnfAmount(2_000_000), "2 000 000 GNF");
  assert.equal(annualLicensePriceLabel(), "2 000 000 GNF / an");
  assert.equal(annualLicensePriceLabel().includes("2 000 000"), true);
  assert.equal(ANNUAL_LICENSE.includes.some((item) => item.includes("30 jours de grâce")), true);
  assert.equal(ANNUAL_LICENSE.includes.some((item) => item.includes("jamais bloquées")), true);
  const summary = publicPricingSummary();
  assert.equal(summary.price_gnf, ANNUAL_LICENSE_PRICE_GNF);
  assert.equal(summary.label.includes("GNF"), true);
  const plans = readFileSync("src/lib/entitlements-catalog.ts", "utf8");
  assert.doesNotMatch(plans, /2[_\s]?000[_\s]?000/);
});

test("page publique /tarifs : prix lisible, essai sans carte, démo et WhatsApp", () => {
  const page = readFileSync("src/app/tarifs/page.tsx", "utf8");
  const form = readFileSync("src/components/landing/TrialSignupForm.tsx", "utf8");
  assert.match(page, /annualLicensePriceLabel\(\)/);
  assert.match(page, /Démarrer l&apos;essai libre/);
  assert.match(page, /\/demo\/etablissement-1/);
  assert.match(page, /buildWhatsAppUrl/);
  assert.match(page, /Tarifs et essai libre/);
  assert.match(form, /\/api\/essai/);
  assert.doesNotMatch(form, /type\s*=\s*"password"|card_number|cvv|numéro de carte/i);
  const root = readFileSync("src/app/page.tsx", "utf8");
  assert.doesNotMatch(root, /TarifsPage|\/tarifs/);
  const api = readFileSync("src/app/api/essai/route.ts", "utf8");
  assert.match(api, /createSupabaseAdmin/);
  assert.match(api, /Cache-Control.*no-store/);
  assert.match(api, /UNIVIA_TRIAL_SIGNUP_ENABLED/);
  assert.match(api, /inviteUserByEmail/);
  assert.doesNotMatch(api, /access_url|generateLink/);
  assert.doesNotMatch(form, /access_url|accessUrl/);
  assert.doesNotMatch(api, /card_number|cvv|payment_method/);
});

test("contact WhatsApp : numéro configurable, sinon lien de partage sans numéro inventé", () => {
  assert.equal(normalizeWhatsAppNumber("+224 620 00 00 00"), "224620000000");
  assert.equal(normalizeWhatsAppNumber("123"), null);
  assert.equal(normalizeWhatsAppNumber("abc"), null);
  const message = buildWhatsAppMessage("Institut Fictif");
  assert.match(message, /2 000 000 GNF/);
  const configured = buildWhatsAppUrl(message, "+224 620 00 00 00");
  assert.match(configured, /^https:\/\/wa\.me\/224620000000\?text=/);
  assert.match(decodeURIComponent(configured), /Institut Fictif/);
  const fallback = buildWhatsAppUrl(message, "");
  assert.match(fallback, /^https:\/\/wa\.me\/\?text=/);
  assert.equal(whatsAppContactConfigured("224620000000"), true);
  assert.equal(whatsAppContactConfigured(""), false);
  const pageSource = readFileSync("src/app/tarifs/page.tsx", "utf8");
  assert.doesNotMatch(pageSource, /wa\.me\/\d{8,}/, "aucun numéro réel codé en dur");
});

test("essai libre : validé sans carte, champs minimaux uniquement", () => {
  const invalidName = validateTrialSignup({ school_name: " ", director_email: "a@b.test" });
  assert.equal(invalidName.ok, false);
  const invalidEmail = validateTrialSignup({ school_name: "Institut Fictif", director_email: "pas-un-email" });
  assert.equal(invalidEmail.ok, false);
  const valid = validateTrialSignup({
    school_name: "Institut Fictif",
    director_email: "DIRECTION@EXEMPLE.TEST",
    card_number: "4242424242424242",
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(Object.keys(valid.value).sort(), ["director_email", "school_name"]);
    assert.equal(valid.value.director_email, "direction@exemple.test");
    assert.equal("card_number" in valid.value, false);
  }
});

test("essai démarré bout-en-bout sans carte ni intervention manuelle avec un établissement fictif", async () => {
  const repo = memoryTrialRepo();
  const now = new Date("2026-12-23T12:00:00.000Z");
  const started = await startFreeTrial(
    repo,
    {
      school_name: "Institut Fictif de Conakry",
      director_email: "direction@fictif.test",
      card_number: "4000000000000000",
    },
    { now, schoolId: "11111111-1111-4111-8111-111111111111" }
  );
  assert.equal(started.ok, true);
  if (!started.ok) return;
  assert.equal(started.result.school.slug, "institut-fictif-de-conakry");
  assert.equal(started.result.school.is_demo, false);
  assert.equal(started.result.card_required, false);
  assert.equal(started.result.manual_review_required, false);
  assert.equal(started.result.subscription.status, "trial");
  assert.equal(started.result.subscription.grace_period_days, 7);
  assert.equal(
    started.result.trial_end,
    new Date(now.getTime() + FREE_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  );
  assert.deepEqual([...started.result.entitlements.active_modules], ["core", "academic"]);
  assert.equal(started.result.invitation_sent, true);
  assert.equal("access_url" in started.result, false);
  assert.equal(repo.schools.length, 1);
  assert.equal(repo.subscriptions.length, 1);
  assert.equal(repo.entitlements.length, 1);
  assert.equal(repo.invites.length, 1);
  assert.equal("card_number" in (repo.subscriptions[0] ?? {}), false);
  assert.equal("payment_method" in (repo.subscriptions[0] ?? {}), false);

  // Un second établissement de même nom reçoit un slug distinct, sans écraser le premier.
  const second = await startFreeTrial(
    repo,
    { school_name: "Institut Fictif de Conakry", director_email: "autre@fictif.test" },
    { now, schoolId: "22222222-2222-4222-8222-222222222222" }
  );
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.result.school.slug, "institut-fictif-de-conakry-2");
});

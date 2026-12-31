import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkExternalMapping,
  hashPartnerSecret,
  integrationActivatable,
  isSafeWebhookUrl,
  partnerKeyAuthorized,
  signWebhook,
  validatePartnerScopes,
  verifyWebhookSignature,
  webhookRetryDelaySeconds,
} from "../src/lib/partner-api.ts";

/**
 * #435 — clés scopées par tenant stockées hachées, webhooks signés
 * idempotents, aucune intégration présentée sans contrat ni sandbox.
 */

test("scopes are minimal and catalogued", () => {
  assert.equal(validatePartnerScopes(["students:read"]).ok, true);
  assert.equal(validatePartnerScopes(["students:write"]).ok, false);
  assert.equal(validatePartnerScopes([]).ok, false);
  assert.equal(validatePartnerScopes(["*"]).ok, false);
});

test("a key only works for its tenant, scope and validity window", () => {
  const key = {
    school_id: "school-a",
    scopes: ["students:read"],
    status: "active" as const,
    expires_at: "2027-01-01T00:00:00Z",
  };
  const now = "2026-12-18T00:00:00Z";
  assert.equal(partnerKeyAuthorized(key, "school-a", "students:read", now), true);
  assert.equal(partnerKeyAuthorized(key, "school-b", "students:read", now), false);
  assert.equal(partnerKeyAuthorized(key, "school-a", "attendance:read", now), false);
  assert.equal(
    partnerKeyAuthorized({ ...key, status: "revoked" }, "school-a", "students:read", now),
    false
  );
  assert.equal(
    partnerKeyAuthorized(key, "school-a", "students:read", "2027-06-01T00:00:00Z"),
    false
  );
  assert.match(hashPartnerSecret("secret-de-test"), /^[0-9a-f]{64}$/);
  assert.notEqual(hashPartnerSecret("secret-de-test"), "secret-de-test");
});

test("webhook urls are public https only", () => {
  assert.equal(isSafeWebhookUrl("https://partenaire.exemple.invalid/hook"), true);
  assert.equal(isSafeWebhookUrl("http://partenaire.exemple.invalid/hook"), false);
  assert.equal(isSafeWebhookUrl("https://localhost/hook"), false);
  assert.equal(isSafeWebhookUrl("https://service.localhost/hook"), false);
  assert.equal(isSafeWebhookUrl("https://metadata.google.internal/hook"), false);
  assert.equal(isSafeWebhookUrl("https://printer.local/hook"), false);
  assert.equal(isSafeWebhookUrl("https://service.localhost./hook"), false);
  assert.equal(isSafeWebhookUrl("https://127.0.0.1/hook"), false);
  assert.equal(isSafeWebhookUrl("https://192.168.1.10/hook"), false);
  assert.equal(isSafeWebhookUrl("https://100.64.0.1/hook"), false);
  assert.equal(isSafeWebhookUrl("https://100.127.255.254/hook"), false);
  assert.equal(isSafeWebhookUrl("https://100.63.255.254/hook"), true);
  assert.equal(isSafeWebhookUrl("https://100.128.0.1/hook"), true);
  // WHATWG URL canonicalizes legacy numeric IPv4 forms before validation.
  assert.equal(isSafeWebhookUrl("https://0x64400001/hook"), false);
  assert.equal(isSafeWebhookUrl("https://user:pass@exemple.invalid/hook"), false);
});

test("webhook signatures verify, expire and reject tampering", () => {
  const secret = "secret-webhook-de-test";
  const body = JSON.stringify({ id: "evt-1", type: "candidate.decision_published" });
  const header = signWebhook(secret, 1_700_000_000, body);
  assert.equal(verifyWebhookSignature(secret, header, body, 1_700_000_100), true);
  assert.equal(verifyWebhookSignature(secret, header, `${body} `, 1_700_000_100), false);
  assert.equal(verifyWebhookSignature(secret, header, body, 1_700_001_000), false);
  assert.equal(verifyWebhookSignature("autre-secret", header, body, 1_700_000_100), false);
  assert.equal(webhookRetryDelaySeconds(1), 30);
  assert.equal(webhookRetryDelaySeconds(5), null);
});

test("integration requires contract and sandbox before activation", () => {
  assert.equal(
    integrationActivatable({
      name: "Moodle",
      use_case: "Synchroniser les cours",
      owner: "Direction des études",
      data_contract: "Utilisateurs et cours, lecture seule",
      disable_criteria: "Arrêt sur demande de l'établissement",
      sandbox_tested: false,
    }).ok,
    false
  );
  assert.equal(
    integrationActivatable({
      name: "Moodle",
      use_case: "Synchroniser les cours",
      owner: "Direction des études",
      data_contract: "Utilisateurs et cours, lecture seule",
      disable_criteria: "Arrêt sur demande de l'établissement",
      sandbox_tested: true,
    }).ok,
    true
  );
  assert.equal(integrationActivatable({ name: "Moodle" }).ok, false);
});

test("external mappings never merge ambiguous people", () => {
  const existing = new Map([["ext-1", "user-1"]]);
  assert.equal(checkExternalMapping(existing, "ext-2", "user-2"), "create");
  assert.equal(checkExternalMapping(existing, "ext-1", "user-1"), "same");
  assert.equal(checkExternalMapping(existing, "ext-1", "user-2"), "conflict");
});

test("route is director-only, secrets hashed, subscriptions disabled", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/partner-integrations/route.ts",
    "utf8"
  );
  assert.match(route, /direction_uniquement/);
  assert.match(route, /hashPartnerSecret\(secret\)/);
  assert.match(route, /status: "disabled"/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.doesNotMatch(route, /key_hash: secret/);
  const sql = readFileSync(
    "supabase/migrations/20261227000025_partner_api_webhooks.sql",
    "utf8"
  );
  assert.match(sql, /unique \(subscription_id, event_id\)/);
  assert.match(sql, /default 'disabled'/);
  const doc = readFileSync("docs/API_PARTENAIRES.md", "utf8");
  assert.match(doc, /aucune intégration externe active/);
});

test("endpoints partenaires scopés : ressource, scope, Bearer strict", async () => {
  const {
    PARTNER_READ_RESOURCES,
    parsePartnerBearer,
    partnerReadResource,
    partnerKeyAuthorized,
  } = await import("../src/lib/partner-api.ts");
  assert.equal(partnerReadResource("students")?.scope, "students:read");
  assert.equal(partnerReadResource("enrollments")?.scope, "enrollments:read");
  assert.equal(partnerReadResource("attendance")?.scope, "attendance:read");
  assert.equal(partnerReadResource("catalogue")?.scope, "catalogue:read");
  assert.equal(partnerReadResource("payments"), null);
  // Projection minimale : jamais e-mail, téléphone ni photo.
  for (const definition of Object.values(PARTNER_READ_RESOURCES)) {
    assert.doesNotMatch(definition.columns, /email|telephone|photo|code_qr/);
  }
  assert.equal(
    parsePartnerBearer("Bearer univia_abcdefghijklmnopqrstuvwxyz0123456789"),
    "univia_abcdefghijklmnopqrstuvwxyz0123456789"
  );
  assert.equal(parsePartnerBearer("Bearer autre_secret"), null);
  assert.equal(parsePartnerBearer(null), null);
  const key = {
    school_id: "school-a",
    scopes: ["students:read"],
    status: "active" as const,
    expires_at: null,
  };
  assert.equal(
    partnerKeyAuthorized(key, "school-a", "students:read", "2026-12-18T00:00:00Z"),
    true
  );
  assert.equal(
    partnerKeyAuthorized(key, "school-b", "students:read", "2026-12-18T00:00:00Z"),
    false
  );
  assert.equal(
    partnerKeyAuthorized(key, "school-a", "attendance:read", "2026-12-18T00:00:00Z"),
    false
  );
});

test("route partenaire : tenant dérivé de la clé, webhooks dormants", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(
    "src/app/api/partner/v1/[resource]/route.ts",
    "utf8"
  );
  assert.match(route, /hashPartnerSecret\(secret\)/);
  assert.match(route, /\.eq\("school_id", record\.school_id\)/);
  assert.match(route, /scope_non_autorise/);
  assert.match(route, /fonctionnalite_non_deployee/);
  // Aucun envoi sortant, aucune écriture métier.
  assert.doesNotMatch(route, /fetch\(|\.insert\(|\.delete\(/);
});

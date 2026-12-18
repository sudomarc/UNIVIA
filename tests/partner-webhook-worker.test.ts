import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  acceptWebhookDelivery,
  buildSignedWebhookRequest,
  decideWebhookDelivery,
  nextWebhookAttemptAt,
} from "../src/lib/partner-webhook-worker.ts";

const read = (path: string) => readFileSync(path, "utf8");
const NOW = "2026-12-18T02:00:00Z";
const queued = { status: "queued", attempts: 0, next_attempt_at: null };

test("worker dormant : abonnement désactivé ou révoqué = suppression sans envoi", () => {
  for (const subscriptionStatus of ["disabled", "revoked", "inconnu"]) {
    assert.deepEqual(
      decideWebhookDelivery({
        subscriptionStatus,
        delivery: queued,
        secretAvailable: true,
        nowIso: NOW,
      }),
      { action: "suppress", error_code: "webhooks_desactives" }
    );
  }
});

test("worker dormant : sans coffre de secrets, même actif ne part pas", () => {
  assert.deepEqual(
    decideWebhookDelivery({
      subscriptionStatus: "active",
      delivery: queued,
      secretAvailable: false,
      nowIso: NOW,
    }),
    { action: "suppress", error_code: "coffre_secrets_absent" }
  );
  assert.deepEqual(
    decideWebhookDelivery({
      subscriptionStatus: "active",
      delivery: { status: "failed", attempts: 5, next_attempt_at: null },
      secretAvailable: true,
      nowIso: NOW,
    }),
    { action: "dead", error_code: "tentatives_epuisees" }
  );
  assert.equal(
    decideWebhookDelivery({
      subscriptionStatus: "active",
      delivery: { status: "failed", attempts: 1, next_attempt_at: "2026-12-18T03:00:00Z" },
      secretAvailable: true,
      nowIso: NOW,
    }).action,
    "wait"
  );
  assert.equal(
    decideWebhookDelivery({
      subscriptionStatus: "active",
      delivery: queued,
      secretAvailable: true,
      nowIso: NOW,
    }).action,
    "ready"
  );
});

test("worker dormant : requête signée vérifiable par une cible fictive locale", () => {
  const secret = "secret-webhook-fictif";
  const request = buildSignedWebhookRequest({
    url: "https://partenaire.exemple.invalid/hook",
    secret,
    envelope: {
      id: "evt-fictif-1",
      type: "candidate.decision_published",
      school_id: "ecole-fictive",
      occurred_at: NOW,
      data: { reference: "ref-fictive" },
    },
    nowSeconds: 1_700_000_000,
  });
  // Cible fictive : aucun appel réseau, vérification locale seulement.
  const seen = new Set<string>();
  assert.deepEqual(
    acceptWebhookDelivery({
      secret,
      signatureHeader: request.headers["x-univia-signature"],
      body: request.body,
      eventId: request.headers["x-univia-event-id"],
      seenEventIds: seen,
      nowSeconds: 1_700_000_100,
    }),
    { ok: true }
  );
  seen.add("evt-fictif-1");
  // Rejeu exact refusé, même dans la fenêtre temporelle.
  assert.equal(
    acceptWebhookDelivery({
      secret,
      signatureHeader: request.headers["x-univia-signature"],
      body: request.body,
      eventId: "evt-fictif-1",
      seenEventIds: seen,
      nowSeconds: 1_700_000_100,
    }).ok,
    false
  );
  // Signature expirée refusée (anti-rejeu temporel).
  assert.equal(
    acceptWebhookDelivery({
      secret,
      signatureHeader: request.headers["x-univia-signature"],
      body: request.body,
      eventId: "evt-fictif-2",
      seenEventIds: seen,
      nowSeconds: 1_700_001_000,
    }).ok,
    false
  );
  // Corps altéré refusé.
  assert.equal(
    acceptWebhookDelivery({
      secret,
      signatureHeader: request.headers["x-univia-signature"],
      body: `${request.body} `,
      eventId: "evt-fictif-3",
      seenEventIds: seen,
      nowSeconds: 1_700_000_100,
    }).ok,
    false
  );
});

test("worker dormant : backoff borné puis abandon journalisé", () => {
  assert.equal(nextWebhookAttemptAt(1, NOW), "2026-12-18T02:00:30.000Z");
  assert.equal(nextWebhookAttemptAt(4, NOW), "2026-12-18T02:04:00.000Z");
  assert.equal(nextWebhookAttemptAt(5, NOW), null);
});

test("worker dormant : route dev seul, aucun appel sortant, repli 503", () => {
  const route = read("src/app/api/platform/partner-webhooks/process/route.ts");
  assert.match(route, /account\.role !== "dev"/);
  assert.match(route, /secretAvailable: false/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(route, /sent: 0/);
  // Aucun envoi sortant dans la route ni dans le module worker.
  assert.doesNotMatch(route, /\bfetch\s*\(/);
  const worker = read("src/lib/partner-webhook-worker.ts");
  assert.doesNotMatch(worker, /\bfetch\s*\(/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  emailSafePayload,
  isRetryableDeliveryError,
  isSafeActionPath,
  nextRetryDelaySeconds,
  resolveDelivery,
  validateNotificationEvent,
} from "../src/lib/notification-events.ts";

/**
 * #221 — catalogue d'événements métier, outbox idempotente, préférences
 * et désabonnement (obligatoires protégés), e-mail sans contenu sensible
 * et désactivé sans fournisseur configuré, retries bornés.
 */

const SLUG = "institut-exemple";

function validEvent(overrides: Record<string, unknown> = {}) {
  const result = validateNotificationEvent(
    {
      event_code: "candidate.decision_published",
      dedupe_key: "decision:app-123:v1",
      payload: { reference: "CAND-123", status: "admis" },
      action_path: `/${SLUG}/admissions`,
      ...overrides,
    } as never,
    SLUG
  );
  assert.equal(result.ok, true);
  return result.ok ? result.value : never();
}
function never(): never {
  throw new Error("unreachable");
}

test("only catalogued events with whitelisted payload are accepted", () => {
  assert.equal(validEvent().mandatory, true);
  assert.equal(
    validateNotificationEvent(
      {
        event_code: "evenement.invente",
        dedupe_key: "decision:app-123:v1",
        action_path: `/${SLUG}/admissions`,
      },
      SLUG
    ).ok,
    false
  );
  // Montant / note dans le payload : refusé, jamais divulgué.
  assert.equal(
    validateNotificationEvent(
      {
        event_code: "candidate.decision_published",
        dedupe_key: "decision:app-123:v1",
        payload: { reference: "CAND-123", amount: "500000" },
        action_path: `/${SLUG}/admissions`,
      },
      SLUG
    ).ok,
    false
  );
  assert.equal(
    validateNotificationEvent(
      {
        event_code: "candidate.decision_published",
        dedupe_key: "court",
        action_path: `/${SLUG}/admissions`,
      },
      SLUG
    ).ok,
    false
  );
});

test("action links stay inside the tenant and require authentication", () => {
  assert.equal(isSafeActionPath(`/${SLUG}/admissions`, SLUG), true);
  assert.equal(isSafeActionPath("https://exemple.invalid/phishing", SLUG), false);
  assert.equal(isSafeActionPath("//exemple.invalid", SLUG), false);
  assert.equal(isSafeActionPath("/autre-tenant/admissions", SLUG), false);
  assert.equal(isSafeActionPath(`/${SLUG}/../platform`, SLUG), false);
});

test("mandatory events ignore opt-out, optional ones respect it", () => {
  const prefs = {
    in_app_enabled: false,
    email_enabled: false,
    opted_out_events: ["candidate.decision_published", "candidate.stage_changed"],
  };
  const mandatory = resolveDelivery(validEvent(), prefs, true);
  assert.deepEqual(
    mandatory.map((d) => d.status),
    ["queued", "queued"]
  );

  const optional = validEvent({
    event_code: "candidate.stage_changed",
    payload: { reference: "CAND-123", from_status: "a", to_status: "b" },
  });
  assert.deepEqual(resolveDelivery(optional, prefs, true), [
    { channel: "in_app", status: "suppressed", reason: "desabonnement" },
  ]);
});

test("email is suppressed without a configured provider, never faked", () => {
  const decisions = resolveDelivery(
    validEvent(),
    { in_app_enabled: true, email_enabled: true },
    false
  );
  assert.deepEqual(decisions, [
    { channel: "in_app", status: "queued", reason: null },
    {
      channel: "email",
      status: "suppressed",
      reason: "fournisseur_email_non_configure",
    },
  ]);
  // Contenu e-mail : référence + lien seulement, pas le statut détaillé.
  assert.deepEqual(emailSafePayload(validEvent()), {
    action_path: `/${SLUG}/admissions`,
    reference: "CAND-123",
  });
});

test("retries are bounded, backoff capped, permanent errors stop", () => {
  assert.equal(nextRetryDelaySeconds(1), 60);
  assert.equal(nextRetryDelaySeconds(2), 120);
  assert.equal(nextRetryDelaySeconds(4), 480);
  assert.equal(nextRetryDelaySeconds(5), null);
  assert.equal(isRetryableDeliveryError("fournisseur_timeout"), true);
  assert.equal(isRetryableDeliveryError("adresse_invalide"), false);
});

test("route is tenant-scoped, idempotent and falls back to 503", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/notification-events/route.ts",
    "utf8"
  );
  assert.match(route, /destinataire_hors_tenant/);
  assert.match(route, /ignoreDuplicates: true/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000022_business_notification_outbox.sql",
    "utf8"
  );
  assert.match(
    sql,
    /unique \(school_id, recipient_user_id, event_code, dedupe_key, channel\)/
  );
  assert.match(sql, /grant select, insert on public\.notification_delivery_attempts/);
});

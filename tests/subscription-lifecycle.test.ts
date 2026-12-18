import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  decideSubscriptionTransition,
  effectiveSubscriptionStatus,
  entitlementsActive,
  subscriptionDataAccess,
} from "../src/lib/subscription-lifecycle.ts";

/**
 * #210 — cycle de vie : transitions tracées, plateforme seule pour
 * activer/suspendre, pas de suspension automatique sans règle validée.
 */

test("tenant cannot activate or suspend its own subscription", () => {
  for (const actorRole of ["director", "admin", "accountant"]) {
    assert.equal(
      decideSubscriptionTransition({
        from: "trial",
        to: "active",
        actorRole,
      }).ok,
      false,
      actorRole
    );
    assert.equal(
      decideSubscriptionTransition({
        from: "active",
        to: "paused",
        actorRole,
        reason: "impayé constaté",
      }).ok,
      false,
      actorRole
    );
  }
  assert.equal(
    decideSubscriptionTransition({
      from: "trial",
      to: "active",
      actorRole: "platform",
    }).ok,
    true
  );
});

test("suspension and cancellation require a reason, terminal states stay terminal", () => {
  assert.equal(
    decideSubscriptionTransition({
      from: "active",
      to: "paused",
      actorRole: "platform",
    }).ok,
    false
  );
  assert.equal(
    decideSubscriptionTransition({
      from: "cancelled",
      to: "active",
      actorRole: "platform",
    }).ok,
    false
  );
  assert.equal(
    decideSubscriptionTransition({
      from: "paused",
      to: "active",
      actorRole: "dev",
    }).ok,
    true
  );
});

test("automatic suspension needs a validated contract rule", () => {
  const base = {
    from: "past_due" as const,
    to: "paused" as const,
    actorRole: "platform",
    reason: "échéance dépassée",
    automatic: true,
  };
  assert.equal(decideSubscriptionTransition(base).ok, false);
  assert.equal(
    decideSubscriptionTransition({ ...base, contractRuleValidated: true }).ok,
    true
  );
});

test("effective status derives past_due during grace then expired", () => {
  const subscription = {
    status: "active",
    current_period_end: "2026-12-01T00:00:00Z",
    grace_period_days: 7,
  };
  assert.equal(
    effectiveSubscriptionStatus(subscription, new Date("2026-11-30T00:00:00Z")),
    "active"
  );
  assert.equal(
    effectiveSubscriptionStatus(subscription, new Date("2026-12-05T00:00:00Z")),
    "past_due"
  );
  assert.equal(
    effectiveSubscriptionStatus(subscription, new Date("2026-12-20T00:00:00Z")),
    "expired"
  );
  assert.equal(
    entitlementsActive(subscription, new Date("2026-12-05T00:00:00Z")),
    true
  );
  assert.equal(
    entitlementsActive(subscription, new Date("2026-12-20T00:00:00Z")),
    false
  );
  assert.deepEqual(subscriptionDataAccess("paused"), {
    read: true,
    export: true,
    write: false,
  });
  assert.deepEqual(subscriptionDataAccess("cancelled"), {
    read: true,
    export: true,
    write: false,
  });
});

test("tenant POST no longer self-activates and events are historised", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/subscription/route.ts",
    "utf8"
  );
  assert.match(route, /transition_abonnement_plateforme_requise/);
  assert.doesNotMatch(route, /status: "active"/);
  const sql = readFileSync(
    "supabase/migrations/20261227000018_subscription_lifecycle.sql",
    "utf8"
  );
  assert.match(sql, /subscription_events/);
  assert.match(sql, /contract_rule_validated boolean\s+not null default false/);
});

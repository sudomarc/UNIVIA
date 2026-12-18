import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkPlatformTransitionInput,
  decideSubscriptionTransition,
} from "../src/lib/subscription-lifecycle.ts";

const read = (path: string) => readFileSync(path, "utf8");

test("transition plateforme : entrée validée, automatique refusée", () => {
  assert.deepEqual(
    checkPlatformTransitionInput({ to_status: "paused", reason: "Impayé confirmé" }),
    { ok: true, value: { to: "paused", reason: "Impayé confirmé" } }
  );
  assert.equal(
    checkPlatformTransitionInput({ to_status: "paused", automatic: true }).ok,
    false
  );
  assert.equal(checkPlatformTransitionInput({ to_status: "bogus" }).ok, false);
  assert.equal(
    checkPlatformTransitionInput({ to_status: "cancelled", reason: "x" }).ok,
    false
  );
});

test("transition plateforme : tenant refusé, plateforme tracée, motif exigé", () => {
  assert.equal(
    decideSubscriptionTransition({
      from: "trial",
      to: "active",
      actorRole: "director",
    }).ok,
    false
  );
  assert.equal(
    decideSubscriptionTransition({
      from: "active",
      to: "paused",
      actorRole: "dev",
    }).ok,
    false
  );
  assert.equal(
    decideSubscriptionTransition({
      from: "active",
      to: "paused",
      actorRole: "dev",
      reason: "Impayé confirmé",
    }).ok,
    true
  );
  assert.equal(
    decideSubscriptionTransition({
      from: "cancelled",
      to: "active",
      actorRole: "dev",
      reason: "Retour client",
    }).ok,
    false
  );
});

test("route transition : dev seul, journal avant mutation, concurrence, 503", () => {
  const route = read("src/app/api/platform/subscriptions/transition/route.ts");
  assert.match(route, /account\.role !== "dev"/);
  assert.match(route, /subscription_events/);
  assert.match(route, /\.eq\("status", from\)/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(route, /decideSubscriptionTransition/);
  assert.match(route, /replayed: true/);
});

test("route provisionnement advance : dev seul, idempotent, manuel refusé", () => {
  const route = read("src/app/api/platform/provisioning/advance/route.ts");
  assert.match(route, /account\.role !== "dev"/);
  assert.match(route, /etape_manuelle/);
  assert.match(route, /invite_director/);
  assert.match(route, /replayed: true/);
  assert.match(route, /etape_precedente_incomplete/);
  assert.match(route, /periode_abonnement_requise/);
  // Aucun envoi réel : pas d'appel e-mail dans la route.
  assert.doesNotMatch(route, /sendEmail|resend|smtp/i);
});

test("migration statut expiré : élargissement seul", () => {
  const migration = read(
    "supabase/migrations/20261227000038_subscription_expired_status.sql"
  );
  assert.match(migration, /'expired'/);
  assert.doesNotMatch(migration, /drop table|delete from/i);
});

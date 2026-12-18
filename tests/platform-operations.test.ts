import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  allowedSubscriptionTransitions,
  checkTransitionReason,
  provisioningStepActionable,
  transitionReasonRequired,
} from "../src/lib/platform-operations.ts";

const read = (path: string) => readFileSync(path, "utf8");

test("opérations plateforme : transitions proposées = machine à états serveur", () => {
  assert.deepEqual(allowedSubscriptionTransitions("trial"), [
    "active",
    "cancelled",
    "expired",
  ]);
  assert.deepEqual(allowedSubscriptionTransitions("cancelled"), []);
  assert.deepEqual(allowedSubscriptionTransitions("inconnu"), []);
});

test("opérations plateforme : motif obligatoire pour suspendre/résilier", () => {
  assert.equal(transitionReasonRequired("paused"), true);
  assert.equal(transitionReasonRequired("cancelled"), true);
  assert.equal(transitionReasonRequired("active"), false);
  assert.equal(checkTransitionReason("paused", ""), false);
  assert.equal(checkTransitionReason("paused", "Impayé confirmé"), true);
  assert.equal(checkTransitionReason("active", ""), true);
});

test("opérations plateforme : étapes manuelles jamais actionnables", () => {
  const allDone = {
    validate_input: "done",
    create_tenant: "done",
    create_subscription: "done",
    resolve_entitlements: "done",
    invite_director: "pending",
    init_academic_settings: "done",
    verify_isolation: "done",
    acceptance_gate: "pending",
  } as const;
  assert.equal(provisioningStepActionable("invite_director", allDone), false);
  assert.equal(provisioningStepActionable("acceptance_gate", allDone), false);
  assert.equal(provisioningStepActionable("verify_isolation", allDone), false);
  // Étape serveur bloquée tant qu'une précédente serveur n'est pas terminée.
  assert.equal(
    provisioningStepActionable("create_subscription", {
      validate_input: "done",
      create_tenant: "pending",
    }),
    false
  );
  assert.equal(
    provisioningStepActionable("create_subscription", {
      validate_input: "done",
      create_tenant: "done",
    }),
    true
  );
  // Une étape manuelle en attente ne bloque pas les étapes serveur suivantes.
  assert.equal(
    provisioningStepActionable("init_academic_settings", {
      validate_input: "done",
      create_tenant: "done",
      create_subscription: "done",
      resolve_entitlements: "done",
      invite_director: "pending",
    }),
    true
  );
});

test("opérations plateforme : route lecture dev seul, tenant refusé, repli 503", () => {
  const route = read("src/app/api/platform/operations/route.ts");
  assert.match(route, /account\.role !== "dev"/);
  assert.match(route, /role_dev_requis/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(route, /provisioning_runs/);
  assert.match(route, /school_subscriptions/);
  // Lecture seule : aucune mutation dans cette route.
  assert.doesNotMatch(route, /\.insert\(|\.update\(|\.delete\(/);
});

test("opérations plateforme : écran via routes existantes, aucun envoi réel", () => {
  const screen = read("src/components/platform/PlatformOperationsManager.tsx");
  assert.match(screen, /\/api\/platform\/subscriptions\/transition/);
  assert.match(screen, /\/api\/platform\/provisioning\/advance/);
  assert.match(screen, /checkTransitionReason/);
  assert.match(screen, /MANUAL_PROVISIONING_STEPS/);
  assert.match(screen, /aucun e-mail réel/);
  assert.doesNotMatch(screen, /sendEmail|resend|smtp/i);
  const page = read("src/app/platform/operations/page.tsx");
  assert.match(page, /PlatformOperationsManager/);
});

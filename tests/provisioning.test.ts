import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  directorCanBeInvited,
  provisioningComplete,
  provisioningSnapshot,
  remainingProvisioningSteps,
  validateProvisioningInput,
} from "../src/lib/provisioning.ts";

/**
 * #213 — provisionnement idempotent, récupérable, Directeur invité
 * sans mot de passe temporaire et rattaché à un seul établissement.
 */

const INPUT = {
  name: "Institut Exemple",
  slug: "institut-exemple",
  plan_code: "professional",
  director_email: "direction@exemple.invalid",
};

test("input validation rejects reserved slugs and bad emails", () => {
  assert.equal(validateProvisioningInput(INPUT).ok, true);
  assert.equal(
    validateProvisioningInput({ ...INPUT, slug: "platform" }).ok,
    false
  );
  assert.equal(
    validateProvisioningInput({ ...INPUT, slug: "Slug Invalide" }).ok,
    false
  );
  assert.equal(
    validateProvisioningInput({ ...INPUT, director_email: "pas-un-email" }).ok,
    false
  );
  assert.equal(validateProvisioningInput({ ...INPUT, name: "X" }).ok, false);
});

test("partial failure resumes at the first unfinished step", () => {
  assert.deepEqual(
    remainingProvisioningSteps({
      validate_input: "done",
      create_tenant: "done",
      create_subscription: "failed",
    }),
    [
      "create_subscription",
      "resolve_entitlements",
      "invite_director",
      "init_academic_settings",
      "verify_isolation",
      "acceptance_gate",
    ]
  );
  assert.equal(provisioningComplete({}), false);
  assert.equal(
    provisioningComplete({
      validate_input: "done",
      create_tenant: "done",
      create_subscription: "done",
      resolve_entitlements: "done",
      invite_director: "done",
      init_academic_settings: "done",
      verify_isolation: "done",
      acceptance_gate: "done",
    }),
    true
  );
});

test("director belongs to a single establishment and snapshot has no secret", () => {
  assert.equal(directorCanBeInvited([], "school-a"), true);
  assert.equal(directorCanBeInvited(["school-a"], "school-a"), true);
  assert.equal(directorCanBeInvited(["school-b"], "school-a"), false);
  const snapshot = provisioningSnapshot(INPUT);
  assert.deepEqual(Object.keys(snapshot).sort(), [
    "director_email",
    "name",
    "plan_code",
    "slug",
  ]);
});

test("route requires idempotency key, dev role and replays safely", () => {
  const route = readFileSync(
    "src/app/api/platform/provisioning/route.ts",
    "utf8"
  );
  assert.match(route, /cle_idempotence_requise/);
  assert.match(route, /role_dev_requis/);
  assert.match(route, /replayed: true/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.doesNotMatch(route, /password/i);
  const sql = readFileSync(
    "supabase/migrations/20261227000021_provisioning_runs.sql",
    "utf8"
  );
  assert.match(sql, /idempotency_key text not null unique/);
  assert.match(sql, /unique \(run_id, step\)/);
  const runbook = readFileSync("docs/ONBOARDING_ECOLE.md", "utf8");
  assert.match(runbook, /acceptance_gate/);
  assert.match(runbook, /aucun mot de passe temporaire/);
});

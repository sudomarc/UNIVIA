import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildSimulatedMessage,
  createSimulatedProvider,
  dormantReminderEvent,
  enqueueSimulatedMessage,
  processSimulatedMessageOutbox,
  resolveMessageDelivery,
  validateMessageEvent,
  type MessageOutboxStore,
  type MessageTenant,
  type MessagePreferences,
} from "../src/lib/notification-delivery.ts";

/**
 * #586 — fournisseur WhatsApp/SMS simulé sur l'outbox : journal, retries,
 * dédoublonnage, préférences/désabonnement, rappel de demande dormante
 * (scénario 8) et isolation tenant. Aucun envoi réel.
 */

const TENANT_A: MessageTenant = {
  school_id: "ecole-a",
  school_slug: "institut-exemple-a",
  school_name: "Institut Exemple A",
};
const TENANT_B: MessageTenant = {
  school_id: "ecole-b",
  school_slug: "institut-exemple-b",
  school_name: "Institut Exemple B",
};
const PREFERENCES: MessagePreferences = {
  phone: "+224600000001",
  whatsapp_enabled: true,
  sms_enabled: true,
};
const NOW = "2026-12-24T10:00:00.000Z";

function makeStore(): MessageOutboxStore {
  return { rows: [], attempts: [] };
}

function makeIdFactory() {
  let n = 0;
  return () => `outbox-${++n}`;
}

function event(overrides: Record<string, unknown> = {}) {
  return {
    event_code: "action_request.decided",
    dedupe_key: "decision:req-123:v1",
    payload: { reference: "REQ-123", status: "approved" },
    action_path: `/${TENANT_A.school_slug}/dashboard`,
    ...overrides,
  } as never;
}

test("WhatsApp primaire, SMS en secours : journal simulé, jamais d'envoi réel", async () => {
  const source = readFileSync("src/lib/notification-delivery.ts", "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /https?:\/\/api\.whatsapp/);

  const store = makeStore();
  const enqueued = enqueueSimulatedMessage(store, {
    tenant: TENANT_A,
    recipientUserId: "user-a",
    preferences: PREFERENCES,
    event: event(),
    mode: "simulated",
    nowIso: NOW,
    newId: makeIdFactory(),
  });
  assert.equal(enqueued.ok, true);
  assert.equal(enqueued.ok && enqueued.inserted, 1);
  assert.deepEqual(
    enqueued.ok && enqueued.rows.map((r) => r.channel),
    ["whatsapp"]
  );

  const provider = createSimulatedProvider();
  const summary = await processSimulatedMessageOutbox({
    store,
    send: provider.send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.deepEqual(summary, {
    processed: 1,
    sent: 1,
    failed: 0,
    dead: 0,
    suppressed: 0,
    fallback_enqueued: 0,
  });
  assert.equal(provider.journal.length, 1);
  assert.ok(provider.journal.every((a) => a.provider === "simulated" && a.real_send === false));
  assert.ok(
    provider.journal.every(
      (a) =>
        typeof a.provider_message_id === "string" &&
        a.provider_message_id.startsWith("sim:")
    )
  );
  assert.match(store.rows[0].body, /^\[UNIVIA Institut Exemple A\]/);
  assert.ok(store.rows[0].body.endsWith(`/${TENANT_A.school_slug}/dashboard`));
});

test("rejeu sans doublon, échec journalisé puis réessai avec backoff", async () => {
  const store = makeStore();
  const input = {
    tenant: TENANT_A,
    recipientUserId: "user-a",
    preferences: { ...PREFERENCES, sms_enabled: false },
    event: event(),
    mode: "simulated" as const,
    nowIso: NOW,
    newId: makeIdFactory(),
  };
  assert.equal(enqueueSimulatedMessage(store, input).ok, true);
  const replay = enqueueSimulatedMessage(store, input);
  assert.equal(replay.ok && replay.replayed, true);
  assert.equal(store.rows.length, 1);

  const provider = createSimulatedProvider({ failWith: "fournisseur_timeout" });
  const first = await processSimulatedMessageOutbox({
    store,
    send: provider.send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(first.failed, 1);
  assert.equal(store.rows[0].status, "failed");
  assert.equal(store.rows[0].attempts, 1);
  assert.equal(store.rows[0].next_attempt_at, "2026-12-24T10:01:00.000Z");
  assert.equal(store.attempts[0].error_code, "fournisseur_timeout");
  assert.equal(store.attempts[0].provider, "simulated");
  assert.equal(store.attempts[0].real_send, false);

  // Avant l'échéance : rien ne part.
  const early = await processSimulatedMessageOutbox({
    store,
    send: createSimulatedProvider().send,
    mode: "simulated",
    now: new Date("2026-12-24T10:00:30.000Z"),
    newId: makeIdFactory(),
  });
  assert.equal(early.processed, 0);

  const retry = await processSimulatedMessageOutbox({
    store,
    send: createSimulatedProvider().send,
    mode: "simulated",
    now: new Date("2026-12-24T10:01:00.000Z"),
    newId: makeIdFactory(),
  });
  assert.equal(retry.sent, 1);
  assert.equal(store.rows[0].status, "sent");
  assert.equal(store.rows.length, 1);
  assert.equal(store.attempts.length, 2);
  assert.deepEqual(
    store.attempts.map((a) => a.attempt_no),
    [1, 2]
  );
});

test("échec WhatsApp définitif : un seul repli SMS, sans doublon", async () => {
  const store = makeStore();
  enqueueSimulatedMessage(store, {
    tenant: TENANT_A,
    recipientUserId: "user-a",
    preferences: PREFERENCES,
    event: event(),
    mode: "simulated",
    nowIso: NOW,
    newId: makeIdFactory(),
  });
  const provider = createSimulatedProvider({
    failWith: (message) =>
      message.channel === "whatsapp" ? "numero_non_inscrit" : null,
  });
  const summary = await processSimulatedMessageOutbox({
    store,
    send: provider.send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(summary.fallback_enqueued, 1);
  const sms = store.rows.find((r) => r.channel === "sms" && r.status === "queued")!;
  assert.ok(sms);
  const second = await processSimulatedMessageOutbox({
    store,
    send: provider.send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(second.sent, 1);
  assert.equal(second.fallback_enqueued, 0);
  assert.equal(
    store.rows.filter((r) => r.status === "sent").length,
    1
  );
});

test("préférences : désabonnement optionnel, rappel 48 h obligatoire", () => {
  const prefs: MessagePreferences = {
    phone: "+224600000001",
    whatsapp_enabled: true,
    sms_enabled: false,
    opted_out_events: ["candidate.deadline_reminder", "action_request.dormant_reminder"],
  };
  const optional = validateMessageEvent(
    {
      event_code: "candidate.deadline_reminder",
      dedupe_key: "deadline:app-123:v1",
      payload: { reference: "CAND-123", deadline: "2026-12-26" },
      action_path: `/${TENANT_A.school_slug}/dashboard`,
    },
    TENANT_A.school_slug
  );
  assert.equal(optional.ok, true);
  assert.deepEqual(
    resolveMessageDelivery({ event: optional.ok && optional.value, preferences: prefs, mode: "simulated" }),
    { ok: true, decisions: [{ channel: null, status: "suppressed", reason: "desabonnement" }] }
  );

  // Scénario 8 « file qui dort » : 48 h sans traitement, rappel obligatoire.
  const reminder = dormantReminderEvent({
    requestId: "req-123",
    schoolSlug: TENANT_A.school_slug,
    ageHours: 48,
  });
  assert.equal(reminder.dedupe_key, "dormant:req-123:48h");
  const validated = validateMessageEvent(reminder, TENANT_A.school_slug);
  assert.equal(validated.ok, true);
  assert.equal(validated.ok && validated.value.mandatory, true);
  assert.deepEqual(
    resolveMessageDelivery({ event: validated.ok && validated.value, preferences: prefs, mode: "simulated" }),
    { ok: true, decisions: [{ channel: "whatsapp", status: "queued", reason: null }] }
  );
});

test("isolation tenant : contenu tiers ou corps altéré supprimé, jamais envoyé", async () => {
  const store = makeStore();
  const foreign = enqueueSimulatedMessage(store, {
    tenant: TENANT_B,
    recipientUserId: "user-b",
    preferences: PREFERENCES,
    event: {
      event_code: "action_request.decided",
      dedupe_key: "decision:req-456:v1",
      payload: { reference: "REQ-456", status: "approved" },
      action_path: `/${TENANT_B.school_slug}/dashboard`,
    },
    mode: "simulated",
    nowIso: NOW,
    newId: makeIdFactory(),
  });
  assert.equal(foreign.ok, true);
  const bodyB = foreign.ok && foreign.rows[0].body;
  assert.ok(!bodyB.includes(TENANT_A.school_name));
  assert.ok(!bodyB.includes(TENANT_A.school_slug));

  // Lien hors tenant et nom d'un autre établissement refusés à l'inscription.
  assert.equal(
    validateMessageEvent(event({ action_path: `/${TENANT_B.school_slug}/dashboard` }), TENANT_A.school_slug).ok,
    false
  );
  const validatedA = validateMessageEvent(event(), TENANT_A.school_slug);
  assert.equal(validatedA.ok, true);
  if (validatedA.ok) {
    assert.throws(() =>
      buildSimulatedMessage(validatedA.value, {
        ...TENANT_A,
        school_name: `${TENANT_A.school_name}] [UNIVIA ${TENANT_B.school_name}`,
      })
    );
  }

  // Altération de la file (injection du nom d'une autre école) : suppressions.
  for (const row of store.rows) {
    row.body = `[UNIVIA ${TENANT_B.school_name}] Decision a traiter - /${TENANT_A.school_slug}/dashboard`;
  }
  const provider = createSimulatedProvider();
  const summary = await processSimulatedMessageOutbox({
    store,
    send: provider.send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(summary.suppressed, 1);
  assert.equal(summary.sent, 0);
  assert.equal(provider.journal.length, 0);
  assert.ok(store.attempts.every((a) => a.error_code === "message_hors_tenant"));
});

test("mode live refusé : aucun envoi réel sans décision Patrick", async () => {
  const store = makeStore();
  const enqueued = enqueueSimulatedMessage(store, {
    tenant: TENANT_A,
    recipientUserId: "user-a",
    preferences: PREFERENCES,
    event: event(),
    mode: "live",
    nowIso: NOW,
    newId: makeIdFactory(),
  });
  assert.deepEqual(enqueued, { ok: false, error: "envoi_reel_non_autorise" });
  const summary = await processSimulatedMessageOutbox({
    store,
    send: createSimulatedProvider().send,
    mode: "live",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(summary.processed, 0);
});

test("repli SMS seulement si autorisé, rappel dormant par palier de 48 h", async () => {
  const store = makeStore();
  enqueueSimulatedMessage(store, {
    tenant: TENANT_A,
    recipientUserId: "user-a",
    preferences: { ...PREFERENCES, sms_enabled: false },
    event: event(),
    mode: "simulated",
    nowIso: NOW,
    newId: makeIdFactory(),
  });
  const summary = await processSimulatedMessageOutbox({
    store,
    send: createSimulatedProvider({ failWith: "numero_non_inscrit" }).send,
    mode: "simulated",
    now: new Date(NOW),
    newId: makeIdFactory(),
  });
  assert.equal(summary.fallback_enqueued, 0);
  assert.equal(store.rows.some((r) => r.channel === "sms"), false);

  assert.throws(() =>
    dormantReminderEvent({ requestId: "req-123", schoolSlug: TENANT_A.school_slug, ageHours: 47 })
  );
  assert.equal(
    dormantReminderEvent({ requestId: "req-123", schoolSlug: TENANT_A.school_slug, ageHours: 49 }).dedupe_key,
    "dormant:req-123:48h"
  );
  assert.equal(
    dormantReminderEvent({ requestId: "req-123", schoolSlug: TENANT_A.school_slug, ageHours: 100 }).dedupe_key,
    "dormant:req-123:96h"
  );
});

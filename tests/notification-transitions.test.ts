import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  candidateTransitionEvent,
  emitNotificationEvent,
  processNotificationOutbox,
  type DueOutboxRow,
  type OutboxRow,
} from "../src/lib/notification-emit.ts";

/**
 * #221 — branchement sur les transitions confirmées et worker sans
 * envoi réel : mapping candidat, émission idempotente (e-mail supprimé
 * sans fournisseur), retries bornés journalisés.
 */

const SLUG = "institut-exemple";
const APP = "11111111-1111-4111-8111-111111111111";

function transition(from: string, to: string) {
  return candidateTransitionEvent({
    applicationId: APP,
    reference: "CAND-123",
    schoolSlug: SLUG,
    from: from as never,
    to: to as never,
  });
}

test("candidate transitions map to catalogued events with stable dedupe keys", () => {
  assert.equal(transition("draft", "submitted")?.event_code, "candidate.application_submitted");
  assert.equal(transition("additional_docs_requested", "submitted")?.event_code, "candidate.application_submitted");
  assert.equal(transition("under_review", "additional_docs_requested")?.event_code, "candidate.documents_requested");
  assert.equal(transition("under_review", "accepted")?.event_code, "candidate.decision_published");
  assert.equal(transition("additional_docs_requested", "rejected")?.event_code, "candidate.decision_published");
  assert.equal(transition("submitted", "under_review")?.event_code, "candidate.stage_changed");
  // Pas de notification pour les transitions internes/non confirmées.
  assert.equal(transition("draft", "withdrawn"), null);
  assert.equal(transition("submitted", "withdrawn"), null);
  // Clé stable : même transition confirmée = même clé (rejeu sans doublon).
  assert.equal(
    transition("under_review", "accepted")?.dedupe_key,
    transition("under_review", "accepted")?.dedupe_key
  );
  // Aucun contenu sensible : référence et statut seulement.
  assert.deepEqual(
    Object.keys(transition("under_review", "accepted")?.payload ?? {}).sort(),
    ["reference", "status"]
  );
});

test("emission queues in-app and suppresses email without a provider", async () => {
  const inserted: OutboxRow[] = [];
  const deps = {
    getPreferences: async () => ({ in_app_enabled: true, email_enabled: true }),
    insertOutbox: async (rows: OutboxRow[]) => {
      const fresh = rows.filter(
        (row) =>
          !inserted.some(
            (existing) =>
              existing.dedupe_key === row.dedupe_key &&
              existing.channel === row.channel
          )
      );
      inserted.push(...fresh);
      return { inserted: fresh.length };
    },
  };
  const event = transition("under_review", "accepted");
  assert.ok(event);
  const first = await emitNotificationEvent(deps, {
    schoolId: "school-1",
    schoolSlug: SLUG,
    recipientUserId: "user-1",
    event,
  });
  assert.deepEqual(first, { ok: true, inserted: 2, replayed: false });
  const byChannel = Object.fromEntries(inserted.map((r) => [r.channel, r]));
  assert.equal(byChannel.in_app.status, "queued");
  assert.equal(byChannel.email.status, "suppressed");
  assert.equal(byChannel.email.suppression_reason, "fournisseur_email_non_configure");
  // Rejeu de la même transition : aucun doublon.
  const replay = await emitNotificationEvent(deps, {
    schoolId: "school-1",
    schoolSlug: SLUG,
    recipientUserId: "user-1",
    event,
  });
  assert.deepEqual(replay, { ok: true, inserted: 0, replayed: true });
  assert.equal(inserted.length, 2);
});

function dueRow(overrides: Partial<DueOutboxRow> = {}): DueOutboxRow {
  return {
    id: "outbox-1",
    channel: "in_app",
    status: "queued",
    attempts: 0,
    payload: { reference: "CAND-123" },
    action_path: `/${SLUG}/admissions`,
    ...overrides,
  };
}

test("worker delivers in-app, suppresses email without provider, journals attempts", async () => {
  const attempts: unknown[] = [];
  const updates: unknown[] = [];
  const summary = await processNotificationOutbox(
    {
      listDue: async () => [
        dueRow(),
        dueRow({ id: "outbox-2", channel: "email" }),
      ],
      recordAttempt: async (a) => void attempts.push(a),
      updateOutbox: async (id, patch) => void updates.push({ id, ...patch }),
      sendEmail: null,
    },
    { now: new Date("2026-12-18T01:00:00Z") }
  );
  assert.deepEqual(summary, { processed: 2, sent: 1, suppressed: 1, failed: 0, dead: 0 });
  assert.equal(attempts.length, 2);
  const emailUpdate = (updates as { id: string; status: string }[]).find(
    (u) => u.id === "outbox-2"
  );
  assert.equal(emailUpdate?.status, "suppressed");
});

test("worker retries are bounded with backoff, then dead; non-retryable dies at once", async () => {
  const updates: { id: string; status: string; next_attempt_at: string | null }[] = [];
  const failing = {
    listDue: async () => [dueRow({ channel: "email", attempts: 0 })],
    recordAttempt: async () => {},
    updateOutbox: async (
      id: string,
      patch: { status: string; next_attempt_at: string | null }
    ) => void updates.push({ id, ...patch }),
    sendEmail: async () => {
      throw new Error("fournisseur_indisponible");
    },
  };
  const first = await processNotificationOutbox(failing, {
    now: new Date("2026-12-18T01:00:00Z"),
  });
  assert.equal(first.failed, 1);
  assert.equal(updates[0].status, "failed");
  assert.equal(updates[0].next_attempt_at, "2026-12-18T01:01:00.000Z");

  updates.length = 0;
  const last = await processNotificationOutbox(
    { ...failing, listDue: async () => [dueRow({ channel: "email", attempts: 4 })] },
    { now: new Date("2026-12-18T01:00:00Z") }
  );
  assert.equal(last.dead, 1);
  assert.equal(updates[0].status, "dead");
  assert.equal(updates[0].next_attempt_at, null);

  updates.length = 0;
  const invalid = await processNotificationOutbox(
    {
      ...failing,
      sendEmail: async () => {
        throw new Error("adresse_invalide");
      },
    },
    { now: new Date("2026-12-18T01:00:00Z") }
  );
  assert.equal(invalid.dead, 1);
});

test("transitions are wired after server confirmation, never blocking", () => {
  const candidate = readFileSync(
    "src/app/api/admissions/candidates/me/applications/[id]/route.ts",
    "utf8"
  );
  const staff = readFileSync(
    "src/app/api/schools/[slug]/admissions/applications/[id]/route.ts",
    "utf8"
  );
  const worker = readFileSync(
    "src/app/api/schools/[slug]/notification-events/worker/route.ts",
    "utf8"
  );
  // Émission après le RPC de transition, dans les deux routes.
  assert.ok(candidate.indexOf("submit_candidate_application") < candidate.indexOf("await emitNotificationFromServer"));
  assert.ok(staff.indexOf("transition_application") < staff.indexOf("await emitNotificationFromServer"));
  assert.match(worker, /processNotificationOutboxFromServer/);
  assert.match(worker, /fonctionnalite_non_deployee/);
});

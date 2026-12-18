import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  additionalDocsDeadlineState,
  candidateNotificationDedupeKey,
  validateAdditionalDocsDeadline,
} from "../src/lib/admissions-deadline.ts";
import { candidateTransitionEvent } from "../src/lib/notification-emit.ts";

/**
 * #320 — délai de pièces complémentaires branché et déduplication des
 * notifications candidat (trigger base + outbox, même transition =
 * même clé, aucun doublon au rejeu).
 */

test("deadline must be a real ISO date, today or future", () => {
  assert.deepEqual(validateAdditionalDocsDeadline("2026-12-25", "2026-12-18"), {
    ok: true,
    deadline: "2026-12-25",
  });
  assert.equal(validateAdditionalDocsDeadline("2026-12-18", "2026-12-18").ok, true);
  assert.equal(validateAdditionalDocsDeadline("2026-12-17", "2026-12-18").ok, false);
  assert.equal(validateAdditionalDocsDeadline("2026-02-30", "2026-12-18").ok, false);
  assert.equal(validateAdditionalDocsDeadline("25/12/2026", "2026-12-18").ok, false);
  assert.equal(validateAdditionalDocsDeadline(null, "2026-12-18").ok, false);
});

test("deadline state is signalled, never an automatic sanction", () => {
  assert.equal(additionalDocsDeadlineState(null, "2026-12-18"), "aucun");
  assert.equal(additionalDocsDeadlineState("2026-12-30", "2026-12-18"), "en_cours");
  assert.equal(additionalDocsDeadlineState("2026-12-21", "2026-12-18"), "proche");
  assert.equal(additionalDocsDeadlineState("2026-12-18", "2026-12-18"), "proche");
  assert.equal(additionalDocsDeadlineState("2026-12-17", "2026-12-18"), "depasse");
});

test("dedupe keys match the database trigger format and are stable", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(
    candidateNotificationDedupeKey(id, "additional_docs_requested"),
    `application:${id}:status:additional_docs_requested`
  );
  const workflow = readFileSync(
    "supabase/migrations/20261211000000_admissions_workflow.sql",
    "utf8"
  );
  assert.match(workflow, /'application:' \|\| new\.id::text \|\| ':status:' \|\| new\.status/);
  assert.match(workflow, /on conflict \(dedupe_key\) do nothing/);
  const dedupeMigration = readFileSync(
    "supabase/migrations/20261227000005_admissions_notification_dedupe.sql",
    "utf8"
  );
  assert.match(dedupeMigration, /candidate_notifications_dedupe_uidx/);
  assert.match(dedupeMigration, /additional_docs_deadline/);
});

test("documents-requested notification carries the deadline, nothing sensitive", () => {
  const event = candidateTransitionEvent({
    applicationId: "11111111-1111-4111-8111-111111111111",
    reference: "CAND-123",
    schoolSlug: "institut-exemple",
    from: "under_review",
    to: "additional_docs_requested",
    deadline: "2026-12-25",
  });
  assert.equal(event?.event_code, "candidate.documents_requested");
  assert.deepEqual(event?.payload, {
    reference: "CAND-123",
    status: "additional_docs_requested",
    deadline: "2026-12-25",
  });
});

test("deadline is wired in staff PATCH and candidate detail, tolerant pre-migration", () => {
  const staff = readFileSync(
    "src/app/api/schools/[slug]/admissions/applications/[id]/route.ts",
    "utf8"
  );
  assert.match(staff, /validateAdditionalDocsDeadline/);
  assert.match(staff, /delai_pieces_sans_demande/);
  assert.match(staff, /additional_docs_deadline: additionalDocsDeadline/);
  assert.match(staff, /deadline: additionalDocsDeadline/);
  const candidate = readFileSync(
    "src/app/api/admissions/candidates/me/applications/[id]/route.ts",
    "utf8"
  );
  assert.match(candidate, /additional_docs_deadline/);
  const portal = readFileSync(
    "src/components/admissions/CandidatePortal.tsx",
    "utf8"
  );
  assert.match(portal, /additional_docs_deadline/);
});

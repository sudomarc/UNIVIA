import { test } from "node:test";
import assert from "node:assert/strict";
import { scolariteQueueSummary, sortScolariteQueue } from "../src/lib/scolarite-actions.ts";

/** #535 — file scolarité priorisée, autres rôles et états finaux exclus. */

const rows = [
  { id: "1", handler_role: "registrar", status: "pending" as const, type: "attestation", created_at: "2026-12-16T08:00:00Z" },
  { id: "2", handler_role: "registrar", status: "pending" as const, type: "absence_justification", created_at: "2026-12-17T08:00:00Z" },
  { id: "3", handler_role: "accountant", status: "pending" as const, type: "payment_declaration", created_at: "2026-12-15T08:00:00Z" },
  { id: "4", handler_role: "registrar", status: "completed" as const, type: "attestation", created_at: "2026-12-14T08:00:00Z" },
];

test("justificatifs d'absence traités avant les attestations", () => {
  assert.deepEqual(sortScolariteQueue(rows).map((r) => r.id), ["2", "1"]);
});

test("résumé de file : total, par type, prochaine demande", () => {
  const summary = scolariteQueueSummary(rows);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byType, { absence_justification: 1, attestation: 1 });
  assert.equal(summary.next?.id, "2");
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  LICENSE_GRACE_DAYS,
  evaluateLocalFirstLicense,
  verifyLocalFirstLicense,
  type LocalFirstLicensePayload,
} from "../src/lib/local-first/license.ts";
import {
  createOutboxState,
  deadLetterOperations,
  drainOutbox,
  enqueueOutboxOperation,
  pendingOutboxOperations,
} from "../src/lib/local-first/sync-outbox.ts";
import {
  PROJECTION_TABLES,
  checkProjectionRead,
  checkProjectionWrite,
  isProjectionTable,
  projectionManifest,
} from "../src/lib/local-first/cloud-projection.ts";

/**
 * #595 — local-first Windows : licence Ed25519 liée à l'école (30 j de
 * grâce puis lecture seule, jamais de blocage des données), outbox
 * idempotente, projection cloud lecture seule.
 */

const SCHOOL_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function ed25519() {
  return generateKeyPairSync("ed25519");
}

function licensePayload(expiresAt: string, issuedAt = "2026-01-01T00:00:00.000Z"): string {
  return JSON.stringify({
    license_version: 1,
    school_id: SCHOOL_ID,
    school_slug: "institut-fictif",
    issued_at: issuedAt,
    expires_at: expiresAt,
    grace_days: LICENSE_GRACE_DAYS,
    workstations: "unlimited",
  });
}

function signedLicense(expiresAt: string) {
  const { privateKey, publicKey } = ed25519();
  const payloadJson = licensePayload(expiresAt);
  const signature = sign(null, Buffer.from(payloadJson, "utf8"), privateKey);
  return {
    payloadJson,
    signatureBase64: signature.toString("base64"),
    publicKeySpkiBase64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
}

test("licence : signature Ed25519 vérifiée, tamper et mauvaise clé refusés", () => {
  const lic = signedLicense("2027-01-01T00:00:00.000Z");
  const verified = verifyLocalFirstLicense(lic.payloadJson, lic.signatureBase64, lic.publicKeySpkiBase64);
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.license.school_slug, "institut-fictif");
    assert.equal(verified.license.workstations, "unlimited");
  }
  // Un octet modifié casse la signature.
  const tampered = lic.payloadJson.replace("institut-fictif", "institut-vole");
  assert.equal(verifyLocalFirstLicense(tampered, lic.signatureBase64, lic.publicKeySpkiBase64).ok, false);
  // Une autre clé publique refuse.
  const other = ed25519().publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const result = verifyLocalFirstLicense(lic.payloadJson, lic.signatureBase64, other);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "bad_signature");
  assert.equal(verifyLocalFirstLicense("{json cassé", lic.signatureBase64, lic.publicKeySpkiBase64).ok, false);
});

test("licence : refus des charges incohérentes (version, grâce, postes, dates)", () => {
  const { privateKey, publicKey } = ed25519();
  const mk = (mutate: (payload: Record<string, unknown>) => Record<string, unknown>) => {
    const payload = mutate({
      license_version: 1,
      school_id: SCHOOL_ID,
      school_slug: "institut-fictif",
      issued_at: "2026-01-01T00:00:00.000Z",
      expires_at: "2027-01-01T00:00:00.000Z",
      grace_days: LICENSE_GRACE_DAYS,
      workstations: "unlimited",
    });
    const json = JSON.stringify(payload);
    return { json, sig: sign(null, Buffer.from(json, "utf8"), privateKey).toString("base64"), pub: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
  };
  assert.equal(verifyLocalFirstLicense(mk((p) => ({ ...p, license_version: 2 })).json, mk((p) => ({ ...p, license_version: 2 })).sig, mk((p) => ({ ...p, license_version: 2 })).pub).ok, false);
  const grace30 = mk((p) => ({ ...p, grace_days: 30 }));
  assert.equal(verifyLocalFirstLicense(grace30.json, grace30.sig, grace30.pub).ok, true);
  const grace45 = mk((p) => ({ ...p, grace_days: 45 }));
  assert.equal(verifyLocalFirstLicense(grace45.json, grace45.sig, grace45.pub).ok, false);
  const fivePosts = mk((p) => ({ ...p, workstations: 5 }));
  assert.equal(verifyLocalFirstLicense(fivePosts.json, fivePosts.sig, fivePosts.pub).ok, false);
  const inverted = mk((p) => ({ ...p, issued_at: "2028-01-01T00:00:00.000Z" }));
  assert.equal(verifyLocalFirstLicense(inverted.json, inverted.sig, inverted.pub).ok, false);
});

test("licence : valide → grâce 30 j → lecture seule, lecture et export jamais retirés", () => {
  const lic = signedLicense("2026-06-01T00:00:00.000Z");
  const verified = verifyLocalFirstLicense(lic.payloadJson, lic.signatureBase64, lic.publicKeySpkiBase64);
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  const license = verified.license as LocalFirstLicensePayload;

  const before = evaluateLocalFirstLicense(license, { schoolId: SCHOOL_ID, now: new Date("2026-05-31T00:00:00.000Z") });
  assert.equal(before.ok, true);
  if (before.ok) {
    assert.equal(before.capabilities.state, "valid");
    assert.equal(before.capabilities.can_write, true);
    assert.equal(before.capabilities.can_read, true);
    assert.equal(before.capabilities.can_export, true);
  }

  // Pendant la grâce (moins de 30 jours après expiration) : écriture encore permise.
  const grace = evaluateLocalFirstLicense(license, { schoolId: SCHOOL_ID, now: new Date("2026-06-15T00:00:00.000Z") });
  assert.equal(grace.ok, true);
  if (grace.ok) {
    assert.equal(grace.capabilities.state, "grace");
    assert.equal(grace.capabilities.can_write, true);
    assert.equal(grace.capabilities.can_export, true);
    assert.ok(grace.capabilities.days_remaining > 0 && grace.capabilities.days_remaining <= 30);
  }

  // Après la grâce : écriture stoppée, lecture/export/sync intacts.
  const expired = evaluateLocalFirstLicense(license, { schoolId: SCHOOL_ID, now: new Date("2026-07-15T00:00:00.000Z") });
  assert.equal(expired.ok, true);
  if (expired.ok) {
    assert.equal(expired.capabilities.state, "read_only");
    assert.equal(expired.capabilities.can_write, false);
    assert.equal(expired.capabilities.can_read, true, "jamais de blocage des données");
    assert.equal(expired.capabilities.can_export, true, "jamais de blocage des données");
    assert.equal(expired.capabilities.can_sync_to_cloud, true);
    assert.equal(expired.capabilities.never_blocks_school_data, true);
    assert.equal(expired.capabilities.days_remaining, 0);
  }

  // Une autre école ne peut pas évaluer cette licence.
  const otherSchool = evaluateLocalFirstLicense(license, { schoolId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  assert.equal(otherSchool.ok, false);
  if (!otherSchool.ok) assert.equal(otherSchool.reason, "unknown_school");
});

test("outbox : idempotente par op_id, FIFO, livrée puis acquittée", async () => {
  const state = createOutboxState();
  const op = { op_id: "op-0001-aaaa", table: "students", action: "insert" as const, row_id: "row-1", payload: { nom: "Diallo" } };
  const first = enqueueOutboxOperation(state, op, { now: new Date("2026-12-23T10:00:00.000Z") });
  assert.equal(first.ok && !first.duplicate, true);
  // Rejeu du même op_id : pas de doublon, même séquence.
  const replay = enqueueOutboxOperation(state, op);
  assert.equal(replay.ok && replay.duplicate, true);
  assert.equal(state.ops.length, 1);

  enqueueOutboxOperation(state, { op_id: "op-0002-bbbb", table: "attendance", action: "insert" as const, row_id: "row-2" });
  enqueueOutboxOperation(state, { op_id: "op-0003-cccc", table: "student_results", action: "update" as const, row_id: "row-3" });
  // FIFO : séquences croissantes.
  assert.deepEqual(state.ops.map((o) => o.seq), [1, 2, 3]);

  const delivered: string[] = [];
  const cloudSeen = new Set<string>();
  const result = await drainOutbox(state, async (operation) => {
    // Le cloud déduplique par op_id : une relivre ne duplique pas.
    if (cloudSeen.has(operation.op_id)) throw new Error("duplicate_pas_attendu_ici");
    cloudSeen.add(operation.op_id);
    delivered.push(operation.op_id);
  });
  assert.deepEqual(result.delivered.length, 3);
  assert.deepEqual(delivered, ["op-0001-aaaa", "op-0002-bbbb", "op-0003-cccc"]);
  // Acquittées : la file est vide.
  assert.equal(pendingOutboxOperations(state).length, 0);
  assert.equal(result.retried.length, 0);
  assert.equal(result.dead.length, 0);
});

test("outbox : backoff puis dead letter conservée, rien n'est perdu", async () => {
  const state = createOutboxState();
  enqueueOutboxOperation(state, { op_id: "op-fail-0001", table: "students", action: "insert" as const, row_id: "row-1" });
  const now = new Date("2026-12-23T10:00:00.000Z");
  let attempts = 0;
  const first = await drainOutbox(
    state,
    async () => {
      attempts += 1;
      throw new Error("reseau_coupe");
    },
    { now, maxAttempts: 3, backoffMs: (n) => n * 1000 }
  );
  assert.equal(first.delivered.length, 0);
  assert.equal(first.retried.length, 1);
  assert.equal(attempts, 1);
  const pending = pendingOutboxOperations(state);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].attempts, 1);
  assert.equal(pending[0].last_error, "reseau_coupe");
  assert.ok(pending[0].next_attempt_at);

  // Trop tôt : l'opération n'est pas relivrée avant next_attempt_at.
  const tooSoon = await drainOutbox(state, async () => {}, { now: new Date(now.getTime() + 500) });
  assert.equal(tooSoon.delivered.length, 0);

  // Épuisement des essais : dead letter conservée, jamais supprimée.
  const later = new Date(now.getTime() + 10_000);
  const second = await drainOutbox(
    state,
    async () => {
      throw new Error("reseau_coupe");
    },
    { now: later, maxAttempts: 3 }
  );
  assert.equal(second.delivered.length, 0);
  assert.equal(second.retried.length, 1);
  assert.equal(second.dead.length, 0);

  // Troisième échec : dead letter conservée, jamais supprimée.
  const third = await drainOutbox(
    state,
    async () => {
      throw new Error("reseau_coupe");
    },
    { now: new Date(later.getTime() + 10_000), maxAttempts: 3 }
  );
  assert.equal(third.delivered.length, 0);
  assert.equal(third.dead.length, 1);
  const dead = deadLetterOperations(state);
  assert.equal(dead.length, 1);
  assert.equal(dead[0].op_id, "op-fail-0001");
  assert.equal(dead[0].attempts, 3);
  assert.equal(pendingOutboxOperations(state).length, 1, "la dead letter reste en file");
});

test("outbox : opération invalide refusée", () => {
  const state = createOutboxState();
  assert.equal(enqueueOutboxOperation(state, { op_id: "court", table: "students", action: "insert", row_id: "r" }).ok, false);
  assert.equal(
    enqueueOutboxOperation(state, { op_id: "op-0001-aaaa", table: "students", action: "drop" as never, row_id: "row-1" }).ok,
    false
  );
  assert.equal(state.ops.length, 0);
});

test("projection cloud : lecture seule absolue, écriture toujours refusée", () => {
  for (const table of PROJECTION_TABLES) {
    assert.equal(isProjectionTable(table), true);
    assert.equal(checkProjectionRead(table).ok, true);
    for (const action of ["insert", "update", "delete"] as const) {
      const write = checkProjectionWrite(table, action, { licenseState: "valid", schoolId: SCHOOL_ID });
      assert.equal(write.ok, false);
      assert.equal(write.error, "cloud_projection_read_only");
    }
  }
  assert.equal(checkProjectionRead("payments_internal").ok, false);
  assert.equal(checkProjectionWrite("students", "delete", { licenseState: "read_only" }).error, "cloud_projection_read_only");
  const manifest = projectionManifest();
  assert.equal(manifest.direction, "school_to_cloud");
  assert.equal(manifest.write, "none");
  assert.equal(manifest.source_of_truth, "local_school_server");
  for (const table of manifest.tables) {
    assert.equal(table.write, "none");
    assert.ok(table.columns.length > 0);
  }
});

test("doc #595 : décision actée, prix 2 000 000 GNF/an, limites honnêtes", () => {
  const doc = readFileSync("docs/LOCAL_FIRST_ARCHITECTURE.md", "utf8");
  assert.match(doc, /Tauri 2/);
  assert.match(doc, /SQLite.*WAL/);
  assert.match(doc, /2 000 000 GNF \/ an/);
  assert.match(doc, /30 jours|30 j/);
  assert.match(doc, /lecture seule/);
  assert.match(doc, /jamais.*bloqu|ne sont jamais bloquées/);
  assert.match(doc, /Postes illimités/);
  // Les éléments non produits sont assumés, pas prétendus.
  assert.match(doc, /Non produit dans ce dépôt/);
  const pricing = readFileSync("src/lib/public-pricing.ts", "utf8");
  assert.match(pricing, /2_000_000/);
  assert.match(pricing, /ANNUAL_LICENSE_PROVISIONAL = true/);
});

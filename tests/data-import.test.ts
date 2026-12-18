import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  IMPORT_TEMPLATES,
  importErrorReport,
  isValidImportIdempotencyKey,
  planImport,
  remainingImportRows,
} from "../src/lib/data-import.ts";

/**
 * #438 — modèles versionnés, dry-run = même rapport sans écriture,
 * doublons/conflits expliqués, idempotence et reprise par lot.
 */

test("templates are versioned for every domain", () => {
  for (const template of Object.values(IMPORT_TEMPLATES)) {
    assert.equal(template.version, 1);
    assert.ok(template.requiredColumns.includes("external_id"));
  }
});

test("dry-run plan classifies create, existing, duplicate and errors", () => {
  const plan = planImport(
    "students",
    [
      { external_id: "etu-1", nom: "Diallo" },
      { external_id: "etu-2", nom: "Barry" },
      { external_id: "etu-1", nom: "Doublon" },
      { external_id: "etu-3" },
      { external_id: "etu-4", nom: "Sow", colonne_surprise: "x" },
      { nom: "Sans identifiant" },
    ],
    new Map([["etu-2", "internal-2"]])
  );
  assert.deepEqual(plan.counts, {
    create: 1,
    skip_existing: 1,
    conflict: 1,
    error: 3,
  });
  assert.deepEqual(
    plan.rows.map((r) => r.action),
    ["create", "skip_existing", "conflict", "error", "error", "error"]
  );
  const report = importErrorReport(plan);
  assert.equal(report.length, 4);
  assert.match(report[0], /doublon_dans_fichier/);
});

test("existing mapping is idempotent, never a silent overwrite", () => {
  const rows = [{ external_id: "etu-1", nom: "Diallo" }];
  const first = planImport("students", rows, new Map());
  assert.equal(first.rows[0].action, "create");
  const replay = planImport(
    "students",
    rows,
    new Map([["etu-1", "internal-1"]])
  );
  assert.equal(replay.rows[0].action, "skip_existing");
});

test("resume only returns unjournaled create rows", () => {
  const plan = planImport(
    "groups",
    [
      { external_id: "g-1", nom: "Groupe A" },
      { external_id: "g-2", nom: "Groupe B" },
      { external_id: "g-3", nom: "Groupe C" },
    ],
    new Map()
  );
  assert.deepEqual(
    remainingImportRows(plan, new Set([1, 3])).map((r) => r.row),
    [2]
  );
  assert.equal(isValidImportIdempotencyKey("import-2026-12-18-a"), true);
  assert.equal(isValidImportIdempotencyKey("court"), false);
});

test("route is dry-run only and falls back to 503", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/data-imports/route.ts",
    "utf8"
  );
  assert.match(route, /execution_requiert_autorisation_et_sauvegarde/);
  assert.match(route, /writes_performed: false/);
  assert.match(route, /fonctionnalite_non_deployee/);
  const sql = readFileSync(
    "supabase/migrations/20261227000028_import_batches.sql",
    "utf8"
  );
  assert.match(sql, /unique \(school_id, idempotency_key\)/);
  assert.match(sql, /unique \(school_id, domain, external_id\)/);
  assert.match(sql, /grant select, insert on public\.import_row_journal/);
});

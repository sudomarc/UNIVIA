import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createApplicationReference,
  isApplicationReference,
  isIdempotentResubmission,
  missingRequiredDocuments,
  requiredDocumentCodes,
} from "../src/lib/candidate-application.ts";
import { sanitizeRequiredDocuments } from "../src/lib/public-catalogue.ts";

/**
 * #175 — portail candidat : référence non prédictible, pièces
 * obligatoires avant soumission, double soumission idempotente,
 * journal d'accès aux pièces privées.
 */

test("application reference is unpredictable and well-formed", () => {
  const references = new Set(Array.from({ length: 200 }, () => createApplicationReference()));
  assert.equal(references.size, 200);
  for (const reference of references) {
    assert.equal(isApplicationReference(reference), true, reference);
  }
  // Pas d'horodatage embarqué : deux références consécutives ne se suivent pas.
  assert.notEqual(createApplicationReference(), createApplicationReference());
});

test("required document codes accept strings and configured objects", () => {
  assert.deepEqual(
    requiredDocumentCodes(["diplome_bac", { code: "releve_notes" }, { type: "photo" }, { label: "CV" }, 42, "Diplome Bac"]),
    ["diplome_bac", "releve_notes", "photo", "CV"]
  );
  assert.deepEqual(requiredDocumentCodes(null), []);
  // Le catalogue public expose les mêmes codes (#174).
  assert.deepEqual(
    sanitizeRequiredDocuments([{ code: "diplome_bac" }, { type: "photo" }]),
    ["diplome_bac", "photo"]
  );
});

test("missing required documents are reported before submission", () => {
  assert.deepEqual(
    missingRequiredDocuments(
      [{ code: "diplome_bac" }, { code: "releve_notes" }],
      ["Diplôme Bac"]
    ),
    ["releve_notes"]
  );
  assert.deepEqual(missingRequiredDocuments([], []), []);
  assert.deepEqual(missingRequiredDocuments(null, ["photo"]), []);
  assert.deepEqual(
    missingRequiredDocuments(["diplome_bac"], ["diplome_bac", "photo"]),
    []
  );
});

test("resubmission is idempotent only once submitted or under review", () => {
  assert.equal(isIdempotentResubmission("submitted"), true);
  assert.equal(isIdempotentResubmission("under_review"), true);
  for (const status of ["draft", "additional_docs_requested", "accepted", "withdrawn"]) {
    assert.equal(isIdempotentResubmission(status), false, status);
  }
});

test("creation route no longer builds a predictable reference", () => {
  const route = readFileSync(
    new URL("../src/app/api/admissions/candidates/me/applications/route.ts", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(route, /Math\.random/);
  assert.match(route, /createApplicationReference/);
});

test("document access journal is append-only and candidate-scoped", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000010_application_document_access_events.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /create table if not exists public\.application_document_access_events/);
  assert.match(sql, /grant select, insert on public\.application_document_access_events to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*(update|delete)[^;]*application_document_access_events to authenticated/);
  assert.match(sql, /a\.candidate_id = \(select auth\.uid\(\)\)/);
});

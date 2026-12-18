import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isScholarshipApplicable,
  parseScholarshipDecision,
  scholarshipAmountForFee,
  scholarshipPeriodsOverlap,
} from "../src/lib/scholarship.ts";

/**
 * #314 — décision Direction seule, application comptabilité exactement
 * une fois, historique non supprimable.
 */

test("decision requires kind, reason and exactly one of percentage/amount", () => {
  const ok = parseScholarshipDecision({
    kind: "exoneration",
    percentage: 100,
    reason: "Decision du conseil",
    valid_from: "2026-09-01",
    valid_to: "2027-06-30",
  });
  assert.equal(ok.ok, true);
  assert.equal(
    parseScholarshipDecision({ kind: "bourse", percentage: 50, amount_gnf: 1000, reason: "Motif valide" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({ kind: "bourse", percentage: 50, reason: "" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({ kind: "reduction", percentage: 101, reason: "Motif valide" }).ok,
    false
  );
  assert.equal(
    parseScholarshipDecision({
      kind: "bourse",
      amount_gnf: 50_000,
      reason: "Motif valide",
      valid_from: "2027-01-01",
      valid_to: "2026-01-01",
    }).ok,
    false
  );
});

test("advantage amount distinguishes initial, advantage and remaining", () => {
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 200_000, percentage: 25, amountGnf: null }),
    { initial_gnf: 200_000, advantage_gnf: 50_000, remaining_gnf: 150_000 }
  );
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 80_000, percentage: null, amountGnf: 100_000 }),
    { initial_gnf: 80_000, advantage_gnf: 80_000, remaining_gnf: 0 }
  );
  assert.deepEqual(
    scholarshipAmountForFee({ feeAmountGnf: 200_000, percentage: 100, amountGnf: null }),
    { initial_gnf: 200_000, advantage_gnf: 200_000, remaining_gnf: 0 }
  );
});

test("applicability respects status and validity period; overlap detected", () => {
  assert.equal(
    isScholarshipApplicable({ status: "active", validFrom: "2026-09-01", validTo: "2027-06-30", onDate: "2026-12-17" }),
    true
  );
  assert.equal(
    isScholarshipApplicable({ status: "revoked", validFrom: null, validTo: null, onDate: "2026-12-17" }),
    false
  );
  assert.equal(
    isScholarshipApplicable({ status: "active", validFrom: null, validTo: "2026-06-30", onDate: "2026-12-17" }),
    false
  );
  assert.equal(
    scholarshipPeriodsOverlap(
      { validFrom: "2026-09-01", validTo: "2027-06-30" },
      { validFrom: "2027-01-01", validTo: null }
    ),
    true
  );
  assert.equal(
    scholarshipPeriodsOverlap(
      { validFrom: "2025-09-01", validTo: "2026-06-30" },
      { validFrom: "2026-09-01", validTo: "2027-06-30" }
    ),
    false
  );
});

test("migration: director-only decisions, accountant-only applications, immutable history", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000004_scholarships_direction.sql",
    "utf8"
  );
  assert.match(
    migration,
    /create policy "director decide scholarships"[\s\S]*current_school_role\(\)\) = 'director'/
  );
  assert.doesNotMatch(migration, /in \('director', 'admin'\)[\s\S]*scholarships/);
  assert.match(migration, /create table if not exists public\.scholarship_applications/);
  assert.match(migration, /unique \(scholarship_id, student_id, fee_id\)/);
  assert.match(migration, /scholarship_decision_not_deletable/);
  assert.match(migration, /scholarship_decision_immutable/);
  assert.match(
    migration,
    /create policy "accountant manage scholarship applications"[\s\S]*= 'accountant'/
  );
});

test("routes refuse non-director decisions and non-accountant applications", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/route.ts",
    "utf8"
  );
  const revoke = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/[id]/revoke/route.ts",
    "utf8"
  );
  const apply = readFileSync(
    "src/app/api/schools/[slug]/accounting/scholarships/[id]/apply/route.ts",
    "utf8"
  );
  assert.match(route, /authorize\(request, context, \["director"\]\)/);
  assert.match(revoke, /access\.role !== "director"/);
  assert.match(apply, /finance_write/);
  assert.match(apply, /avantage_deja_applique/);
});

import {
  canReadScholarshipDocuments,
  canUploadScholarshipDocument,
  scholarshipDocumentStoragePath,
  validateScholarshipDocument,
} from "../src/lib/scholarship.ts";

test("scholarship documents: director uploads, director/accountant read", () => {
  assert.equal(canUploadScholarshipDocument("director"), true);
  assert.equal(canUploadScholarshipDocument("admin"), false);
  assert.equal(canUploadScholarshipDocument("accountant"), false);
  assert.equal(canReadScholarshipDocuments("director"), true);
  assert.equal(canReadScholarshipDocuments("accountant"), true);
  assert.equal(canReadScholarshipDocuments("admin"), false);
  assert.equal(canReadScholarshipDocuments("registrar"), false);
  assert.equal(canReadScholarshipDocuments("teacher"), false);
});

test("scholarship document validation checks signature with fake bytes only", () => {
  const fakePdf = new TextEncoder().encode("%PDF-1.4 fictif");
  assert.deepEqual(
    validateScholarshipDocument({ bytes: fakePdf, declaredMimeType: "application/pdf" }),
    { ok: true, mimeType: "application/pdf", extension: "pdf", sizeBytes: fakePdf.byteLength }
  );
  // Signature incohérente avec le type déclaré : refusé.
  assert.equal(
    validateScholarshipDocument({ bytes: fakePdf, declaredMimeType: "image/png" }).ok,
    false
  );
  // DOCX hors bucket privé : refusé même avec signature ZIP.
  const fakeZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]);
  assert.equal(
    validateScholarshipDocument({
      bytes: fakeZip,
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }).ok,
    false
  );
  assert.equal(
    validateScholarshipDocument({ bytes: new Uint8Array(0), declaredMimeType: "application/pdf" }).ok,
    false
  );
  assert.equal(
    scholarshipDocumentStoragePath({
      schoolId: "school-1",
      scholarshipId: "decision-1",
      objectId: "objet-1",
      extension: "pdf",
    }),
    "school-1/scholarships/decision-1/objet-1.pdf"
  );
});

test("scholarship documents migration is append-only and storage prefix restricted", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000036_scholarship_documents.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /create table if not exists public\.scholarship_documents/);
  assert.match(sql, /grant select, insert on public\.scholarship_documents/);
  assert.match(sql, /scholarship_document_immutable/);
  assert.match(sql, /before update or delete on public\.scholarship_documents/);
  assert.match(sql, /\(storage\.foldername\(name\)\)\[2\] = 'scholarships'/);
  assert.match(sql, /in \('director', 'accountant'\)/);
  assert.match(sql, /not exists \(\s+select 1 from public\.scholarship_documents/);
  assert.doesNotMatch(sql, /grant (update|delete).*scholarship_documents/);
});

test("scholarship document routes and screen enforce roles and signed download", () => {
  const route = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/scholarships/[id]/documents/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  const download = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/accounting/scholarships/[id]/documents/[documentId]/download/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  const component = readFileSync(
    new URL("../src/components/schools/ScholarshipDocuments.tsx", import.meta.url),
    "utf8"
  );
  assert.match(route, /canUploadScholarshipDocument/);
  assert.match(route, /canReadScholarshipDocuments/);
  assert.match(route, /validateScholarshipDocument/);
  assert.match(route, /createHash\("sha256"\)/);
  assert.match(route, /from\("school-documents"\)/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(download, /canReadScholarshipDocuments\(access\.role\)/);
  assert.match(download, /createSignedUrl\(document\.storage_path, 60/);
  assert.match(component, /Déposer le justificatif/);
  assert.match(component, /Aucun justificatif déposé/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /Accès refusé/);
});

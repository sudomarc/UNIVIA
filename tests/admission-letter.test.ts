import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  admissionLetterLines,
  buildAdmissionLetterPdf,
  isAdmissionLetterEligible,
} from "../src/lib/admission-letter.ts";

/**
 * #320 — workflow admissions : l'essentiel existait déjà (transitions
 * auditées immuables, décision director seule, documents vérifiés avant
 * décision, conversion idempotente). Ce run ajoute le document
 * d'admission et la déduplication des notifications candidat.
 */

test("admission letter only for accepted or converted applications", () => {
  assert.equal(isAdmissionLetterEligible("accepted"), true);
  assert.equal(isAdmissionLetterEligible("converted"), true);
  for (const status of ["submitted", "under_review", "rejected", "withdrawn"]) {
    assert.equal(isAdmissionLetterEligible(status), false);
  }
});

test("admission letter PDF carries candidate, program and matricule", () => {
  const content = {
    schoolName: "Institut Exemple",
    candidateName: "Candidate Test",
    programName: "Licence Informatique",
    academicYearLabel: "2026-2027",
    decidedAt: "2026-12-17T10:00:00.000Z",
    applicationReference: "ADM-2026-001",
    matricule: "ETU-2026-0001",
  };
  const pdf = buildAdmissionLetterPdf(content);
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("Candidate Test"));
  assert.ok(text.includes("ETU-2026-0001"));
  assert.deepEqual(buildAdmissionLetterPdf(content), pdf);
  assert.ok(admissionLetterLines(content).some((line) => line.includes("Licence")));
});

test("existing workflow guarantees are present in the migration chain", () => {
  const workflow = readFileSync(
    "supabase/migrations/20261211000000_admissions_workflow.sql",
    "utf8"
  );
  const coherence = readFileSync(
    "supabase/migrations/20261218000000_fix_admissions_workflow_coherence.sql",
    "utf8"
  );
  const conversion = readFileSync(
    "supabase/migrations/20261225000002_harden_admissions_conversion_uniqueness.sql",
    "utf8"
  );
  assert.match(workflow, /application_events are immutable/);
  assert.match(workflow, /insert into public\.candidate_notifications/);
  assert.match(coherence, /only the institutional authority may decide/);
  assert.match(coherence, /required document not verified/);
  assert.match(conversion, /convert_application_to_student/);
});

test("notification dedupe migration is additive and scoped", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000005_admissions_notification_dedupe.sql",
    "utf8"
  );
  assert.match(migration, /add column if not exists dedupe_key/);
  assert.match(migration, /candidate_notifications_dedupe_uidx/);
  assert.match(migration, /additional_docs_deadline/);
});

test("admission letter route gates on eligibility and staff role", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/admissions/applications/[id]/admission-letter/route.ts",
    "utf8"
  );
  assert.match(route, /isAdmissionLetterEligible/);
  assert.match(route, /attestation_apres_admission_uniquement/);
  assert.match(route, /"director", "admin", "admissions", "registrar"/);
  assert.match(route, /requireModuleAccessFromSchoolAccess\(access,\s*"admissions"\)/);
  assert.ok(
    route.indexOf("requireModuleAccessFromSchoolAccess") < route.indexOf(".from("),
    "the Admissions entitlement must be checked before reading the application",
  );
});

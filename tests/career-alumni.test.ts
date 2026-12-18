import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canContactAlumni,
  canTransitionInternship,
  canTransitionThesis,
  insertionStatistics,
  validateAlumniTransition,
  validateCareerActivation,
  validateDefense,
  validateInternshipAgreement,
} from "../src/lib/career-alumni.ts";

/**
 * #442 — stages/mémoires/recherche/alumni dormants, rien d'inventé,
 * dossier étudiant conservé, consentement alumni explicite.
 */

test("activation requires an institution-validated need", () => {
  assert.equal(
    validateCareerActivation({ enabled: true, validated_need_reference: null }).ok,
    false
  );
  assert.equal(
    validateCareerActivation({
      enabled: true,
      validated_need_reference: "BESOIN-CAR-01",
    }).ok,
    true
  );
});

test("internship agreement requires partner, both tutors and a period", () => {
  const complete = {
    partnerReference: "CONV-2026-01",
    academicTutorUserId: "tutor-1",
    professionalTutorName: "Mme Exemple",
    startsOn: "2027-01-10",
    endsOn: "2027-04-10",
  };
  assert.equal(validateInternshipAgreement(complete).ok, true);
  assert.equal(
    validateInternshipAgreement({ ...complete, partnerReference: null }).ok,
    false
  );
  assert.equal(
    validateInternshipAgreement({ ...complete, academicTutorUserId: null }).ok,
    false
  );
  assert.equal(
    validateInternshipAgreement({ ...complete, endsOn: "2026-12-01" }).ok,
    false
  );
  assert.equal(canTransitionInternship("draft", "agreement_signed"), true);
  assert.equal(canTransitionInternship("draft", "evaluated"), false);
  assert.equal(canTransitionInternship("evaluated", "in_progress"), false);
});

test("defense requires designated jury and referenced decision", () => {
  assert.equal(
    validateDefense({
      juryReference: "JURY-01",
      decisionReference: "PV-01",
      defendedOn: "2027-06-15",
    }).ok,
    true
  );
  assert.equal(
    validateDefense({
      juryReference: null,
      decisionReference: "PV-01",
      defendedOn: "2027-06-15",
    }).ok,
    false
  );
  assert.equal(canTransitionThesis("submitted", "defended"), true);
  assert.equal(canTransitionThesis("proposed", "defended"), false);
  assert.equal(canTransitionThesis("archived", "in_progress"), false);
});

test("alumni transition needs a graduation reference and keeps consent off", () => {
  const profile = {
    student_id: "student-1",
    graduation_reference: null,
    communications_consent: false,
    professional_email: null,
  };
  assert.equal(validateAlumniTransition(profile).ok, false);
  const graduated = { ...profile, graduation_reference: "DIP-2026-001" };
  assert.equal(validateAlumniTransition(graduated).ok, true);
  assert.equal(canContactAlumni(graduated), false);
  assert.equal(
    canContactAlumni({
      ...graduated,
      communications_consent: true,
      professional_email: "alumni@example.invalid",
    }),
    true
  );
});

test("insertion statistics require legal basis and methodology", () => {
  const records = [
    { quality: "confirmed" as const, employed: true },
    { quality: "confirmed" as const, employed: false },
    { quality: "missing" as const, employed: null },
    { quality: "declarative" as const, employed: true },
  ];
  assert.equal(
    insertionStatistics({
      legalBasisReference: null,
      methodologyReference: "METH-01",
      records,
    }),
    null
  );
  const stats = insertionStatistics({
    legalBasisReference: "BASE-LEGALE-01",
    methodologyReference: "METH-01",
    records,
  });
  assert.deepEqual(stats, {
    confirmed: 2,
    missing: 1,
    declarative: 1,
    employmentRateConfirmed: 0.5,
  });
});

test("migration is dormant, consent defaults off, history append-only", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000032_career_alumni_dormant.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /communications_consent boolean not null default false/);
  assert.match(sql, /unique \(school_id, student_id\)/);
  assert.match(sql, /grant select, insert on public\.career_events/);
  assert.match(sql, /references public\.students\(id\) on delete restrict/);
});

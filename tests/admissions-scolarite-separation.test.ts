import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APPLICATION_STATUSES,
  canTransitionApplication,
  isConversionTransition,
} from "../src/lib/admissions.ts";
import { roleCanAccess, type SchoolRole } from "../src/lib/school-permissions.ts";

const read = (path: string) => readFileSync(path, "utf8");
const studentsLink = read("supabase/migrations/20261224000000_students_candidate_link_uniqueness.sql");
const matriculeLifecycle = read("supabase/migrations/20261202120000_student_matricule_qr_lifecycle.sql");
const scolariteRead = read("supabase/migrations/20261220000000_fix_admissions_submission_and_scolarite_read.sql");

// ---------------------------------------------------------------------------
// Capacités : Admissions et Scolarité restent séparées de académique/finance
// ---------------------------------------------------------------------------

test("admissions traite les candidatures sans accès académique ni financier", () => {
  assert.equal(roleCanAccess("admissions", "school_read"), true);
  assert.equal(roleCanAccess("admissions", "admissions_read"), true);
  assert.equal(roleCanAccess("admissions", "admissions_write"), true);
  assert.equal(roleCanAccess("admissions", "academic_read"), false);
  assert.equal(roleCanAccess("admissions", "academic_write"), false);
  assert.equal(roleCanAccess("admissions", "finance_read"), false);
  assert.equal(roleCanAccess("admissions", "finance_write"), false);
  assert.equal(roleCanAccess("admissions", "student_finance_read"), false);
  assert.equal(roleCanAccess("admissions", "teacher_workspace"), false);
});

test("registrar gère l'académique mais pas les candidatures ni les finances", () => {
  assert.equal(roleCanAccess("registrar", "school_read"), true);
  assert.equal(roleCanAccess("registrar", "academic_read"), true);
  assert.equal(roleCanAccess("registrar", "academic_write"), true);
  assert.equal(roleCanAccess("registrar", "admissions_read"), false);
  assert.equal(roleCanAccess("registrar", "admissions_write"), false);
  assert.equal(roleCanAccess("registrar", "finance_read"), false);
  assert.equal(roleCanAccess("registrar", "finance_write"), false);
});

test("direction et administration gardent les deux périmètres explicites", () => {
  for (const role of ["director", "admin"] as const) {
    assert.equal(roleCanAccess(role, "academic_read"), true);
    assert.equal(roleCanAccess(role, "academic_write"), true);
    assert.equal(roleCanAccess(role, "admissions_read"), true);
    assert.equal(roleCanAccess(role, "admissions_write"), true);
  }
});

test("négatif : aucun rôle non prévu n'obtient admissions_read ou admissions_write", () => {
  for (const role of ["accountant", "teacher", "registrar"] as const) {
    assert.equal(roleCanAccess(role as SchoolRole, "admissions_read"), false);
    assert.equal(roleCanAccess(role as SchoolRole, "admissions_write"), false);
  }
});

// ---------------------------------------------------------------------------
// Transitions de candidatures : qui peut décider, convertir, instruire
// ---------------------------------------------------------------------------

test("un agent Admissions ne peut pas convertir une candidature admise", () => {
  assert.equal(canTransitionApplication("admissions", "accepted", "converted"), false);
  assert.equal(isConversionTransition("accepted", "converted"), true);
});

test("seul le personnel de Scolarité (et direction) convertit en étudiant", () => {
  for (const role of ["director", "admin", "registrar"] as const) {
    assert.equal(canTransitionApplication(role, "accepted", "converted"), true);
  }
  for (const role of ["admissions", "teacher", "accountant", "candidate"] as const) {
    assert.equal(canTransitionApplication(role, "accepted", "converted"), false);
  }
});

test("la décision officielle (accepter/refuser) reste réservée à la direction", () => {
  assert.equal(canTransitionApplication("director", "under_review", "accepted"), true);
  assert.equal(canTransitionApplication("director", "under_review", "rejected"), true);
  for (const role of ["admin", "admissions", "registrar", "teacher", "accountant"] as const) {
    assert.equal(canTransitionApplication(role, "under_review", "accepted"), false);
    assert.equal(canTransitionApplication(role, "under_review", "rejected"), false);
  }
});

test("un candidat ne peut jamais décider ni convertir son propre dossier", () => {
  for (const target of ["accepted", "rejected", "converted"] as const) {
    for (const from of APPLICATION_STATUSES) {
      assert.equal(canTransitionApplication("candidate", from, target), false);
    }
  }
});

// ---------------------------------------------------------------------------
// Unicité candidat → étudiant (schéma + garde RPC)
// ---------------------------------------------------------------------------

test("la table students lie chaque dossier à son candidat d'origine", () => {
  assert.match(studentsLink, /add column if not exists candidate_id/);
  assert.match(studentsLink, /references public\.candidates\(id\)/);
  assert.match(studentsLink, /students_candidate_fk/);
});

test("un index partiel interdit deux dossiers étudiants pour un même candidat dans un établissement", () => {
  assert.match(studentsLink, /students_school_candidate_unique/);
  assert.match(studentsLink, /\(school_id, candidate_id\)/);
  assert.match(studentsLink, /where candidate_id is not null/);
});

test("le matricule permanent reste unique par établissement", () => {
  assert.match(matriculeLifecycle, /students_school_matricule_unique/);
  assert.match(matriculeLifecycle, /\(school_id, matricule\)/);
  assert.match(matriculeLifecycle, /where matricule is not null/);
});

test("la conversion RPC refuse de convertir un second dossier pour un même candidat dans le même établissement", () => {
  assert.match(studentsLink, /candidate already converted in this school/);
  assert.match(studentsLink, /a2\.converted_student_id is not null/);
  assert.match(studentsLink, /a2\.id <> p_application_id/);
});

test("la conversion RPC lie l'étudiant créé à son candidat", () => {
  assert.match(studentsLink, /school_id, candidate_id, nom, prenom, classe_id/);
  assert.match(studentsLink, /v_application\.school_id,\s*v_candidate\.id,/);
});

// ---------------------------------------------------------------------------
// Scolarité : lecture des dossiers repris, jamais écriture de décision/dossier
// ---------------------------------------------------------------------------

test("Scolarité lit les dossiers acceptés/convertis qu'elle reprend, en lecture seule (#319)", () => {
  assert.match(scolariteRead, /create policy "scolarite read accepted applications"/);
  assert.match(scolariteRead, /status in \('accepted', 'converted'\)/);
  assert.match(scolariteRead, /has_school_capability\('academic_read'\)/);
  const policies = scolariteRead.slice(scolariteRead.indexOf('create policy "scolarite read accepted applications"'));
  assert.doesNotMatch(policies, /for update|for insert|for delete|for all/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO1_INITIAL_STATE,
  DEMO1_ROLE_LABELS,
  type Demo1Attendance,
} from "../src/lib/demo1-fixtures.ts";

/**
 * Harnais E2E léger du parcours pilote mocké (#420, volet automatisé).
 *
 * Équivalent sans navigateur de e2e/tests/pilot-parcours.spec.ts
 * (Playwright) : même enchaînement login fictif → carte QR → scan
 * simulé → présence → vue direction, sur les fixtures Demo 1
 * 100 % fictives. Il complète et ne remplace PAS l'UAT Android réel
 * de Patrick (#420) : caméra, carte imprimée, hors-ligne et
 * resynchronisation restent à prouver sur un vrai téléphone.
 */

test("parcours pilote mocké : login fictif direction, aucun compte réel", () => {
  const director = DEMO1_INITIAL_STATE.users.find((u) => u.role === "director");
  assert.ok(director);
  assert.match(director.email, /@demo1\.univia\.test$/);
  assert.equal(DEMO1_ROLE_LABELS[director.role], "Direction");
});

test("parcours pilote mocké : carte QR = matricule fictif unique par élève", () => {
  const matricules = DEMO1_INITIAL_STATE.students.map((s) => s.matricule);
  assert.equal(new Set(matricules).size, matricules.length);
  assert.ok(matricules.every((m) => /^D1-26-\d{3}$/.test(m)));
});

test("parcours pilote mocké : scan simulé crée une présence, doublon refusé", () => {
  const state = structuredClone(DEMO1_INITIAL_STATE);
  const pending = state.attendance.find((a) => a.status === "pending");
  assert.ok(pending);

  // Scan de la carte : le matricule résout l'élève, présence confirmée.
  const student = state.students.find((s) => s.id === pending.studentId);
  assert.ok(student);
  const scan = (matricule: string): Demo1Attendance | "doublon" | "inconnu" => {
    const scanned = state.students.find((s) => s.matricule === matricule);
    if (!scanned) return "inconnu";
    const entry = state.attendance.find(
      (a) => a.studentId === scanned.id && a.date === pending.date
    );
    if (!entry) return "inconnu";
    if (entry.status === "present") return "doublon";
    entry.status = "present";
    entry.source = "qr";
    return entry;
  };

  const first = scan(student.matricule);
  assert.notEqual(first, "doublon");
  assert.notEqual(first, "inconnu");
  assert.equal(scan(student.matricule), "doublon");
  assert.equal(scan("D1-26-999"), "inconnu");
});

test("parcours pilote mocké : vue direction agrège les présences du jour", () => {
  const present = DEMO1_INITIAL_STATE.attendance.filter(
    (a) => a.status === "present"
  ).length;
  const absent = DEMO1_INITIAL_STATE.attendance.filter(
    (a) => a.status === "absent"
  ).length;
  assert.equal(present + absent + 1, DEMO1_INITIAL_STATE.students.length);
  assert.ok(present > 0);
});

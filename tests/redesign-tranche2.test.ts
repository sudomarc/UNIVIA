import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canSearchStudents,
  parseStudentCommand,
  studentCommandItems,
} from "../src/lib/command-palette.ts";
import { roleCanAccess, type SchoolRole } from "../src/lib/school-permissions.ts";

const ROLES: readonly SchoolRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];

/* ---- Commande : recherche d'élèves, gardes par rôle ---- */

test("commande élèves : seuls les rôles academic_write cherchent des noms", () => {
  for (const role of ROLES) {
    assert.equal(
      canSearchStudents(role),
      roleCanAccess(role, "academic_write"),
      role
    );
  }
  assert.equal(canSearchStudents("director"), true);
  assert.equal(canSearchStudents("registrar"), true);
  // Comptable, enseignant, admissions, agent de pointage : jamais.
  assert.equal(canSearchStudents("accountant"), false);
  assert.equal(canSearchStudents("teacher"), false);
  assert.equal(canSearchStudents("admissions"), false);
  assert.equal(canSearchStudents("attendance_agent"), false);
});

test("commande élèves : l'API /search revérifie tenant, rôle, module, rate-limit", () => {
  const route = readFileSync(
    new URL("../src/app/api/schools/[slug]/search/route.ts", import.meta.url),
    "utf8"
  );
  // Accès établissement résolu depuis la session, jamais du client.
  assert.match(route, /resolveSchoolAccess/);
  assert.match(route, /roleCanAccess\(access\.role, "academic_write"\)/);
  assert.match(route, /requireModuleAccessFromSchoolAccess\(access, "academic"\)/);
  assert.match(route, /applyRateLimit/);
  // Chaque requête est bornée à l'établissement et à son mode démo.
  const schoolFilters = route.match(/\.eq\("school_id", schoolId\)/g) ?? [];
  assert.ok(schoolFilters.length >= 4, "students/classes/courses/teachers bornés");
  assert.match(route, /\.eq\("is_demo", isDemo\)/);
  assert.match(route, /\.is\("archived_at", null\)/);
  // La fiche vit sur /qr?eleve= (panneau), pas sur une route morte.
  assert.match(route, /\/qr\?eleve=/);
  assert.doesNotMatch(route, /\/students`/);
});

test("commande : intention « notes <nom> » lue, nom simple aussi", () => {
  assert.deepEqual(parseStudentCommand("notes Aïcha"), {
    term: "Aïcha",
    segment: "notes",
    explicitSegment: true,
  });
  assert.deepEqual(parseStudentCommand("présence Mamadou Bah"), {
    term: "Mamadou Bah",
    segment: "presence",
    explicitSegment: true,
  });
  assert.deepEqual(parseStudentCommand("fiche Fatou"), {
    term: "Fatou",
    segment: "scolarite",
    explicitSegment: true,
  });
  assert.deepEqual(parseStudentCommand("Aïcha Diallo"), {
    term: "Aïcha Diallo",
    segment: "scolarite",
    explicitSegment: false,
  });
  // Trop court ou caractères refusés par l'API : aucune requête.
  assert.equal(parseStudentCommand("a"), null);
  assert.equal(parseStudentCommand("notes"), null);
  assert.equal(parseStudentCommand("notes a"), null);
  assert.equal(parseStudentCommand(""), null);
  assert.equal(parseStudentCommand("aïcha;drop"), null);
  assert.equal(parseStudentCommand("aïcha%"), null);
});

test("commande élèves : segment Notes jamais exposé en pilote", () => {
  const hits = [{ id: "eleve-1", label: "Aïcha Diallo", detail: "Matricule 2026-041" }];
  const pilote = studentCommandItems("ecole", hits, "notes", true);
  assert.equal(pilote[0].href, "/ecole/qr?eleve=eleve-1&segment=scolarite");
  assert.match(pilote[0].label, /Fiche/);
  const horsPilote = studentCommandItems("ecole", hits, "notes", false);
  assert.equal(horsPilote[0].href, "/ecole/qr?eleve=eleve-1&segment=notes");
  assert.match(horsPilote[0].label, /Notes/);
  const presence = studentCommandItems("ecole", hits, "presence", true);
  assert.equal(presence[0].href, "/ecole/qr?eleve=eleve-1&segment=presence");
  assert.equal(presence[0].kind, "eleve");
});

/* ---- Écrans touchés : tokens, pas de couleurs codées en dur ---- */

test("tranche 2 : écrans touchés sans couleur codée en dur (hors QR/print)", () => {
  const files = [
    "../src/components/schools/DashboardHome.module.css",
    "../src/app/login/login.module.css",
    "../src/app/setup/setup.module.css",
  ];
  for (const file of files) {
    const css = readFileSync(new URL(file, import.meta.url), "utf8");
    const hexes = (css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter(
      // Zone calme QR setup : blanc obligatoire pour scanner.
      (hex) => hex.toLowerCase() !== "#fff"
    );
    assert.deepEqual(hexes, [], file);
  }
  const workspace = readFileSync(
    new URL("../src/components/schools/SchoolWorkspace.module.css", import.meta.url),
    "utf8"
  );
  const beforePrint = workspace.split("@media print")[0];
  const hexes = (beforePrint.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter(
    (hex) => hex.toLowerCase() !== "#fff" && hex !== "#550"
  );
  assert.deepEqual(hexes, [], "SchoolWorkspace hors print");
  // L'impression des cartes QR garde ses couleurs physiques.
  assert.match(workspace, /@media print[\s\S]*#173B68/);
});

test("tranche 2 : fiche panneau, segments, présence du jour gardée", () => {
  const panel = readFileSync(
    new URL("../src/components/schools/StudentPanel.tsx", import.meta.url),
    "utf8"
  );
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /notesAvailable \? \[\{ id: "notes"/);
  assert.match(panel, /attendance\?eleve=/);
  assert.match(panel, /Escape/);
  // Aucune donnée inventée : pas de moyenne ni de solde fabriqués.
  assert.doesNotMatch(panel, /Moyenne|GNF/);
});

test("tranche 2 : scanner conservé, feedback anneau + vibration existante", () => {
  const app = readFileSync(new URL("../public/scanner/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../public/scanner/styles.css", import.meta.url), "utf8");
  const feedback = readFileSync(
    new URL("../public/scanner/lib/feedback.js", import.meta.url),
    "utf8"
  );
  assert.match(app, /classList\.add\("pop"\)/);
  assert.match(css, /ringPop/);
  assert.match(css, /prefers-reduced-motion/);
  // Ligne de scan en transform, plus en top (layout).
  assert.doesNotMatch(css, /@keyframes sweep \{[^}]*top:/);
  assert.match(feedback, /navigator\.vibrate/);
});

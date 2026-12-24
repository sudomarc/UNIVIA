import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  FROZEN_MODULES,
  FROZEN_NAVIGATION_SEGMENTS,
  UNFREEZE_PROOF_CRITERIA,
  isDormantModuleEnabled,
  isFrozenModuleNavigationHref,
} from "../src/lib/frozen-modules.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

const ROLES: readonly SchoolRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];
const SLUG = "etablissement-test";

/**
 * #594 — modules dormants gelés : désactivés par défaut, absents de la
 * navigation quotidienne, aucun code supprimé, critère de dégel écrit.
 */
test("la liste gelée couvre bibliothèque, inventaire, stages, RH, multi-campus et services", () => {
  assert.deepEqual(
    FROZEN_MODULES.map((module) => module.code),
    ["library", "inventory", "career", "hr_payroll", "multi_campus", "campus_services"]
  );
  for (const frozenModule of FROZEN_MODULES) {
    assert.equal(frozenModule.defaultEnabled, false, frozenModule.code);
    assert.ok(frozenModule.label.length > 0, frozenModule.code);
    assert.ok(frozenModule.apiPrefix.startsWith("/api/schools/[slug]/"), frozenModule.code);
  }
});

test("aucun module gelé n'apparaît dans la navigation quotidienne, tous rôles et modes pilote", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const navigation = getSchoolNavigation(SLUG, role, pilotMode);
      for (const item of navigation) {
        assert.equal(
          isFrozenModuleNavigationHref(item.href),
          false,
          `${role} pilot=${pilotMode} expose ${item.href}`
        );
        for (const segment of FROZEN_NAVIGATION_SEGMENTS) {
          assert.ok(!item.href.split("/").includes(segment), `${role} expose ${segment}`);
        }
      }
    }
  }
});

test("activation défensive : désactivé par défaut et jamais actif sans référence validée", () => {
  for (const settings of [
    {},
    { enabled: false, validated_need_reference: "BESOIN-2026-01" },
    { enabled: true },
    { enabled: true, validated_need_reference: "  " },
    { enabled: true, validated_need_reference: "non" },
    { enabled: "true", validated_need_reference: "BESOIN-2026-01" },
  ]) {
    assert.equal(isDormantModuleEnabled(settings), false, JSON.stringify(settings));
  }
  assert.equal(
    isDormantModuleEnabled({ enabled: true, validated_need_reference: "BESOIN-2026-01" }),
    true
  );
  assert.equal(
    isDormantModuleEnabled({ enabled: true, decision_reference: "DECISION-RH-2027" }),
    true
  );
});

test("le code et les routes des modules gelés restent présents, pas supprimés", () => {
  const retained = [
    "src/lib/library.ts",
    "src/lib/inventory.ts",
    "src/lib/career-alumni.ts",
    "src/lib/hr-payroll.ts",
    "src/lib/multi-campus.ts",
    "src/lib/campus-services.ts",
    "src/app/api/schools/[slug]/library/route.ts",
    "src/app/api/schools/[slug]/inventory/route.ts",
    "src/app/api/schools/[slug]/career/route.ts",
    "src/app/api/schools/[slug]/hr-payroll/route.ts",
    "src/app/api/schools/[slug]/campuses/route.ts",
    "src/app/api/schools/[slug]/campus-services/route.ts",
  ];
  for (const path of retained) {
    assert.equal(existsSync(path), true, `${path} doit rester conservé (gel, pas suppression)`);
  }
});

test("le périmètre pilote documente la liste gelée et le critère de dégel", () => {
  const doc = readFileSync("docs/PILOT_SCOPE.md", "utf8");
  for (const label of [
    "Bibliothèque",
    "Inventaire",
    "Stages, mémoires et alumni",
    "RH et paie du personnel",
    "Multi-campus",
    "Services de campus",
  ]) {
    assert.ok(doc.includes(label), label);
  }
  assert.match(doc, /Critère de dégel/);
  assert.match(doc, /paiement rapproché/);
  assert.match(doc, /notification réellement reçue/);
  assert.match(doc, /décision en une action/);
  assert.match(doc, /#420/);
  assert.match(UNFREEZE_PROOF_CRITERIA, /#420/);
});

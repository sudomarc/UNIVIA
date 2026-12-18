import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCOUNTING_OUT_OF_SCOPE,
  accountingActionsForRole,
  buildAccountingQueues,
  canAccessAccountingWorkspace,
} from "../src/lib/accounting-workspace.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

/**
 * #202 — espace Comptabilité distinct de la Direction : files de
 * validation, séparation des tâches, hors-périmètre signalé, rapports
 * alignés sur la validation #302.
 */

test("queues expose pending, legacy review and rejected payments", () => {
  const queues = buildAccountingQueues({
    payments_pending: 4,
    payments_rejected: 1,
    payments_legacy: 9,
  });
  assert.deepEqual(
    queues.map((queue) => [queue.key, queue.count, queue.action]),
    [
      ["paiements_en_attente", 4, "validation"],
      ["paiements_historiques", 9, "revue"],
      ["paiements_rejetes", 1, "suivi"],
    ]
  );
  const unavailable = buildAccountingQueues({
    payments_pending: null,
    payments_rejected: null,
    payments_legacy: null,
  });
  assert.ok(unavailable.every((queue) => queue.count === null));
});

test("only the accountant works in this workspace, direction included out", () => {
  assert.deepEqual(accountingActionsForRole("accountant"), [
    "saisie",
    "validation",
    "revue",
    "export",
  ]);
  for (const role of ["director", "admin", "registrar", "teacher", "admissions", "attendance_agent"]) {
    assert.equal(canAccessAccountingWorkspace(role), false, role);
  }
});

test("out-of-scope features are named, not simulated", () => {
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("prestataire")));
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("abonnement UNIVIA")));
  assert.ok(ACCOUNTING_OUT_OF_SCOPE.some((item) => item.includes("Sanctions automatiques")));
});

test("accounting page is tenant-scoped and excludes pending/rejected from totals", () => {
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");
  assert.match(page, /resolveSchoolAccess/);
  assert.match(page, /canAccessAccountingWorkspace/);
  assert.match(page, /countsAsCollected\(payment\.validation_status\)/);
  assert.match(page, /eq\("school_id", access\.school\.id\)/);
  assert.match(page, /ACCOUNTING_OUT_OF_SCOPE/);
});

test("navigation shows accounting to the accountant only", () => {
  const accountant = getSchoolNavigation("ucao", "accountant", false);
  assert.ok(accountant.some((item) => item.href === "/ucao/accounting"));
  for (const role of ["director", "registrar", "teacher"] as const) {
    assert.ok(
      !getSchoolNavigation("ucao", role, false).some((item) => item.label === "Comptabilité"),
      role
    );
  }
});

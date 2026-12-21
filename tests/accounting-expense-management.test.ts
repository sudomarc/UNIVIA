import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDemoState, DEMO_SLUG } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

const api = (
  state: ReturnType<typeof createDemoState>,
  actor: Parameters<typeof handleDemoApi>[1],
  method: string,
  path: string,
  body: Record<string, unknown> = {}
) => handleDemoApi(state, actor, method, path, body);

test("workspace comptable : création, registre, correction et annulation sont accessibles", () => {
  const component = readFileSync("src/components/schools/AccountingWorkspace.tsx", "utf8");
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");

  assert.match(component, /Registre des dépenses/);
  assert.match(component, /initialExpenses/);
  assert.match(component, /expenseTraceabilityAvailable/);
  assert.match(component, /ActionMenu/);
  assert.match(component, /Motif de correction/);
  assert.match(component, /Motif d'annulation/);
  assert.match(component, /method: "PATCH"/);
  assert.match(component, /Annulée/);
  assert.match(page, /corrected_at,correction_reason,cancelled_at,cancellation_reason/);
  assert.match(page, /expenseTraceabilityAvailable/);
  assert.match(demo, /initialExpenses=\{state\.expenses\.map/);
});

test("démo : une correction exige un motif et conserve son attribution", () => {
  const state = createDemoState();
  const expense = state.expenses[0];
  assert.ok(expense);
  const path = `/api/schools/${DEMO_SLUG}/accounting/expenses/${expense.id}`;

  const missingReason = api(state, "accountant", "PATCH", path, { libelle: "Libellé corrigé" });
  assert.equal(missingReason.status, 400);

  const corrected = api(state, "accountant", "PATCH", path, {
    libelle: "Fournitures corrigées",
    reason: "Erreur de libellé confirmée",
  });
  assert.equal(corrected.status, 200);
  assert.equal(expense.libelle, "Fournitures corrigées");
  assert.equal(expense.correction_reason, "Erreur de libellé confirmée");
  assert.equal(expense.corrected_by, "demo1-user-accountant");
  assert.ok(typeof expense.corrected_at === "string");
});

test("démo : l'annulation est douce, exige un motif et bloque toute modification ultérieure", () => {
  const state = createDemoState();
  const expense = state.expenses[0];
  assert.ok(expense);
  const path = `/api/schools/${DEMO_SLUG}/accounting/expenses/${expense.id}`;

  const missingReason = api(state, "accountant", "PATCH", path, { cancel: true });
  assert.equal(missingReason.status, 400);

  const cancelled = api(state, "accountant", "PATCH", path, {
    cancel: true,
    reason: "Dépense saisie en double",
  });
  assert.equal(cancelled.status, 200);
  assert.ok(expense.cancelled_at);
  assert.equal(expense.cancellation_reason, "Dépense saisie en double");
  assert.equal(expense.cancelled_by, "demo1-user-accountant");
  assert.ok(state.expenses.some((item) => item.id === expense.id));

  const afterCancellation = api(state, "accountant", "PATCH", path, {
    libelle: "Ne doit pas être appliqué",
    reason: "Test de blocage",
  });
  assert.equal(afterCancellation.status, 409);
  assert.notEqual(expense.libelle, "Ne doit pas être appliqué");
});

test("démo : un autre rôle ne peut pas corriger une dépense", () => {
  const state = createDemoState();
  const expense = state.expenses[0];
  assert.ok(expense);
  const result = api(
    state,
    "director",
    "PATCH",
    `/api/schools/${DEMO_SLUG}/accounting/expenses/${expense.id}`,
    { libelle: "Non autorisé", reason: "Test" }
  );
  assert.equal(result.status, 403);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  simulateWorkflow,
  validateWorkflowDefinition,
  type WorkflowDefinition,
} from "../src/lib/workflow-engine.ts";

const definition: WorkflowDefinition = {
  id: "expense-approval",
  caseType: "expense",
  version: 1,
  initialState: "pending",
  states: ["pending", "approved", "rejected", "paid"],
  transitions: [
    {
      id: "approve",
      from: "pending",
      to: "approved",
      requiredPermission: "finance.approve",
      reasonRequired: true,
      condition: { path: "amount_gnf", operator: "less_than_or_equal", value: 5_000_000 },
    },
    {
      id: "pay",
      from: "approved",
      to: "paid",
      requiredPermission: "finance.pay",
      condition: { path: "payment_method", operator: "in", value: ["bank", "cash"] },
    },
  ],
};

test("workflow definitions reject duplicate or dangling states and transitions", () => {
  assert.equal(validateWorkflowDefinition(definition).ok, true);
  assert.deepEqual(
    validateWorkflowDefinition({ ...definition, states: ["pending", "pending"] }),
    { ok: false, error: "etats_workflow_invalides" },
  );
  assert.deepEqual(
    validateWorkflowDefinition({
      ...definition,
      transitions: [{ ...definition.transitions[0], to: "missing" }],
    }),
    { ok: false, error: "transitions_workflow_invalides" },
  );
});

test("simulation follows an authorized path and does not mutate its definition", () => {
  const before = structuredClone(definition);
  const result = simulateWorkflow({
    definition,
    steps: [
      {
        transitionId: "approve",
        actorPermissions: ["finance.approve"],
        reason: "Facture contrôlée",
        context: { amount_gnf: 1_500_000 },
      },
      {
        transitionId: "pay",
        actorPermissions: ["finance.pay"],
        context: { payment_method: "bank" },
      },
    ],
  });

  assert.deepEqual(result, {
    ok: true,
    initialState: "pending",
    finalState: "paid",
    transitions: [
      { transitionId: "approve", from: "pending", to: "approved" },
      { transitionId: "pay", from: "approved", to: "paid" },
    ],
  });
  assert.deepEqual(definition, before);
});

test("simulation rejects missing permission, reason, condition and wrong-state paths", () => {
  const cases = [
    {
      step: { transitionId: "approve", actorPermissions: [], reason: "Motif assez long", context: { amount_gnf: 100 } },
      error: "permission_requise",
    },
    {
      step: { transitionId: "approve", actorPermissions: ["finance.approve"], reason: "non", context: { amount_gnf: 100 } },
      error: "motif_requis",
    },
    {
      step: { transitionId: "approve", actorPermissions: ["finance.approve"], reason: "Dépense contrôlée", context: { amount_gnf: 5_000_001 } },
      error: "condition_non_satisfaite",
    },
    {
      step: { transitionId: "pay", actorPermissions: ["finance.pay"], context: { payment_method: "bank" } },
      error: "etat_source_inattendu",
    },
  ];

  for (const { step, error } of cases) {
    const result = simulateWorkflow({ definition, steps: [step] });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error, error);
      assert.equal(result.failedStep, 0);
      assert.equal(result.currentState, "pending");
      assert.deepEqual(result.transitions, []);
    }
  }
});

test("simulation rejects executable-looking condition paths and oversized scenarios", () => {
  assert.deepEqual(simulateWorkflow(null), {
    ok: false,
    error: "simulation_invalide",
    initialState: null,
    currentState: null,
    failedStep: null,
    transitions: [],
  });
  assert.equal(
    validateWorkflowDefinition({
      ...definition,
      transitions: [{
        ...definition.transitions[0],
        condition: { path: "__proto__.polluted", operator: "exists" },
      }],
    }).ok,
    false,
  );
  const result = simulateWorkflow({
    definition,
    steps: Array.from({ length: 101 }, () => ({
      transitionId: "approve",
      actorPermissions: ["finance.approve"],
      reason: "Motif de test",
    })),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "etapes_simulation_invalides");

  const excessivePermissions = simulateWorkflow({
    definition,
    steps: [{
      transitionId: "approve",
      actorPermissions: Array.from({ length: 65 }, () => "finance.approve"),
    }],
  });
  assert.equal(excessivePermissions.ok, false);
  if (!excessivePermissions.ok) assert.equal(excessivePermissions.error, "etapes_simulation_invalides");
});

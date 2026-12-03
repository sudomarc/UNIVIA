export type PilotGate =
  | "ci"
  | "identity_single"
  | "tenant_isolation"
  | "storage"
  | "finance"
  | "qr"
  | "roles"
  | "privacy"
  | "uat"
  | "production_authorization";

export type PilotGateState = {
  gate: PilotGate;
  status: "not_run" | "passed" | "failed" | "blocked";
  evidence: readonly string[];
};

export const PILOT_GATES: readonly PilotGate[] = [
  "ci",
  "identity_single",
  "tenant_isolation",
  "storage",
  "finance",
  "qr",
  "roles",
  "privacy",
  "uat",
  "production_authorization",
];

export function evaluatePilotReadiness(
  states: readonly PilotGateState[]
): "ready_for_uat" | "blocked" {
  const statesByGate = new Map(states.map((state) => [state.gate, state]));
  for (const gate of PILOT_GATES) {
    if (!statesByGate.has(gate)) return "blocked";
  }

  const technicalGates: PilotGate[] = [
    "ci",
    "identity_single",
    "tenant_isolation",
    "storage",
    "finance",
    "qr",
    "roles",
  ];
  if (technicalGates.some((gate) => statesByGate.get(gate)?.status !== "passed")) {
    return "blocked";
  }
  if (statesByGate.get("privacy")?.status === "failed") return "blocked";
  if (statesByGate.get("uat")?.status === "passed") return "ready_for_uat";
  return "blocked";
}

export function canRecommendProduction(
  states: readonly PilotGateState[]
): "allowed" | "blocked" {
  if (evaluatePilotReadiness(states) !== "ready_for_uat") return "blocked";
  if (states.find((state) => state.gate === "privacy")?.status !== "passed") {
    return "blocked";
  }
  if (states.find((state) => state.gate === "production_authorization")?.status !== "passed") {
    return "blocked";
  }
  return "allowed";
}

/**
 * Noyau déterministe et sans effet de bord pour valider/simuler un parcours
 * administratif avant publication. Les permissions sont des capacités
 * abstraites : leur attribution aux rôles reste du ressort du contexte
 * institutionnel et ne doit pas être déduite ici.
 *
 * Ce module n'effectue aucune lecture/écriture DB et n'est pas encore un
 * moteur persistant de workflows.
 */

export type WorkflowScalar = string | number | boolean | null;
export type WorkflowConditionOperator =
  | "equals"
  | "not_equals"
  | "exists"
  | "greater_than"
  | "greater_than_or_equal"
  | "less_than"
  | "less_than_or_equal"
  | "in";

export type WorkflowCondition = {
  path: string;
  operator: WorkflowConditionOperator;
  value?: WorkflowScalar | readonly WorkflowScalar[];
};

export type WorkflowTransitionDefinition = {
  id: string;
  from: string;
  to: string;
  requiredPermission: string;
  reasonRequired?: boolean;
  condition?: WorkflowCondition;
};

export type WorkflowDefinition = {
  id: string;
  caseType: string;
  version: number;
  initialState: string;
  states: readonly string[];
  transitions: readonly WorkflowTransitionDefinition[];
};

export type WorkflowSimulationStep = {
  transitionId: string;
  actorPermissions: readonly string[];
  context?: Readonly<Record<string, unknown>>;
  reason?: string;
};

export type WorkflowTransitionResult = {
  transitionId: string;
  from: string;
  to: string;
};

export type WorkflowDefinitionValidation =
  | { ok: true; definition: WorkflowDefinition }
  | { ok: false; error: string };

export type WorkflowSimulationResult =
  | {
      ok: true;
      initialState: string;
      finalState: string;
      transitions: readonly WorkflowTransitionResult[];
    }
  | {
      ok: false;
      error: string;
      initialState: string | null;
      currentState: string | null;
      failedStep: number | null;
      transitions: readonly WorkflowTransitionResult[];
    };

const IDENTIFIER = /^[a-z][a-z0-9_-]{0,63}$/;
const PERMISSION = /^[a-z][a-z0-9_.:-]{0,127}$/;
const MAX_STATES = 128;
const MAX_TRANSITIONS = 256;
const MAX_SIMULATION_STEPS = 100;
const MAX_ACTOR_PERMISSIONS = 64;
const MAX_REASON_LENGTH = 500;
const MAX_CONTEXT_BYTES = 32_768;
const FORBIDDEN_PATH_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isScalar(value: unknown): value is WorkflowScalar {
  return value === null
    || typeof value === "string"
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value));
}

function validateCondition(value: unknown): value is WorkflowCondition {
  if (!isRecord(value) || typeof value.path !== "string") return false;
  const segments = value.path.split(".");
  if (
    segments.length === 0
    || segments.length > 8
    || segments.some((segment) => !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(segment)
      || FORBIDDEN_PATH_SEGMENTS.has(segment))
  ) {
    return false;
  }

  const operator = value.operator;
  if (
    operator !== "equals"
    && operator !== "not_equals"
    && operator !== "exists"
    && operator !== "greater_than"
    && operator !== "greater_than_or_equal"
    && operator !== "less_than"
    && operator !== "less_than_or_equal"
    && operator !== "in"
  ) {
    return false;
  }
  if (operator === "exists") return value.value === undefined;
  if (operator === "in") {
    return Array.isArray(value.value) && value.value.length > 0 && value.value.every(isScalar);
  }
  if (!isScalar(value.value)) return false;
  if (
    operator === "greater_than"
    || operator === "greater_than_or_equal"
    || operator === "less_than"
    || operator === "less_than_or_equal"
  ) {
    return typeof value.value === "number";
  }
  return true;
}

/** Valide une définition JSON sans exécuter de code contenu dans celle-ci. */
export function validateWorkflowDefinition(input: unknown): WorkflowDefinitionValidation {
  if (!isRecord(input)) return { ok: false, error: "definition_invalide" };
  if (
    typeof input.id !== "string"
    || !IDENTIFIER.test(input.id)
    || typeof input.caseType !== "string"
    || !IDENTIFIER.test(input.caseType)
    || !Number.isSafeInteger(input.version)
    || (input.version as number) < 1
    || typeof input.initialState !== "string"
    || !IDENTIFIER.test(input.initialState)
    || !Array.isArray(input.states)
    || input.states.length === 0
    || input.states.length > MAX_STATES
    || !Array.isArray(input.transitions)
    || input.transitions.length === 0
    || input.transitions.length > MAX_TRANSITIONS
  ) {
    return { ok: false, error: "definition_invalide" };
  }

  const states = input.states;
  if (
    states.some((state) => typeof state !== "string" || !IDENTIFIER.test(state))
    || new Set(states).size !== states.length
    || !states.includes(input.initialState)
  ) {
    return { ok: false, error: "etats_workflow_invalides" };
  }

  const stateSet = new Set(states);
  const transitionIds = new Set<string>();
  for (const candidate of input.transitions) {
    if (!isRecord(candidate)) return { ok: false, error: "transitions_workflow_invalides" };
    if (
      typeof candidate.id !== "string"
      || !IDENTIFIER.test(candidate.id)
      || transitionIds.has(candidate.id)
      || typeof candidate.from !== "string"
      || !stateSet.has(candidate.from)
      || typeof candidate.to !== "string"
      || !stateSet.has(candidate.to)
      || candidate.from === candidate.to
      || typeof candidate.requiredPermission !== "string"
      || !PERMISSION.test(candidate.requiredPermission)
      || (candidate.reasonRequired !== undefined && typeof candidate.reasonRequired !== "boolean")
      || (candidate.condition !== undefined && !validateCondition(candidate.condition))
    ) {
      return { ok: false, error: "transitions_workflow_invalides" };
    }
    transitionIds.add(candidate.id);
  }

  return {
    ok: true,
    definition: input as unknown as WorkflowDefinition,
  };
}

function readPath(root: Readonly<Record<string, unknown>>, path: string): { exists: boolean; value: unknown } {
  let current: unknown = root;
  for (const segment of path.split(".")) {
    if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return { exists: false, value: undefined };
    }
    current = current[segment];
  }
  return { exists: true, value: current };
}

function contextWithinLimit(context: Readonly<Record<string, unknown>>): boolean {
  try {
    return JSON.stringify(context).length <= MAX_CONTEXT_BYTES;
  } catch {
    return false;
  }
}

function conditionMatches(
  condition: WorkflowCondition,
  context: Readonly<Record<string, unknown>>
): boolean {
  const actual = readPath(context, condition.path);
  if (condition.operator === "exists") return actual.exists;
  if (!actual.exists) return false;
  if (condition.operator === "equals") return actual.value === condition.value;
  if (condition.operator === "not_equals") return actual.value !== condition.value;
  if (condition.operator === "in") {
    return Array.isArray(condition.value)
      && condition.value.some((allowed) => allowed === actual.value);
  }
  if (typeof actual.value !== "number" || typeof condition.value !== "number") return false;
  if (condition.operator === "greater_than") return actual.value > condition.value;
  if (condition.operator === "greater_than_or_equal") return actual.value >= condition.value;
  if (condition.operator === "less_than") return actual.value < condition.value;
  return actual.value <= condition.value;
}

/**
 * Simule un chemin ordonné. Les permissions fournies représentent les
 * capacités de l'acteur dans ce scénario; elles ne sont pas authentifiées ici.
 */
export function simulateWorkflow(input: unknown): WorkflowSimulationResult {
  if (!isRecord(input)) {
    return {
      ok: false,
      error: "simulation_invalide",
      initialState: null,
      currentState: null,
      failedStep: null,
      transitions: [],
    };
  }
  const checked = validateWorkflowDefinition(input.definition);
  if (!checked.ok) {
    return {
      ok: false,
      error: checked.error,
      initialState: null,
      currentState: null,
      failedStep: null,
      transitions: [],
    };
  }
  if (!Array.isArray(input.steps) || input.steps.length > MAX_SIMULATION_STEPS) {
    return {
      ok: false,
      error: "etapes_simulation_invalides",
      initialState: checked.definition.initialState,
      currentState: checked.definition.initialState,
      failedStep: null,
      transitions: [],
    };
  }

  const definition = checked.definition;
  const completed: WorkflowTransitionResult[] = [];
  let currentState = definition.initialState;

  for (let index = 0; index < input.steps.length; index += 1) {
    const candidate = input.steps[index];
    if (
      !isRecord(candidate)
      || typeof candidate.transitionId !== "string"
      || !Array.isArray(candidate.actorPermissions)
      || candidate.actorPermissions.length > MAX_ACTOR_PERMISSIONS
      || !candidate.actorPermissions.every((permission) => typeof permission === "string")
      || !candidate.actorPermissions.every((permission) => PERMISSION.test(permission as string))
      || (candidate.context !== undefined
        && (!isRecord(candidate.context) || !contextWithinLimit(candidate.context)))
      || (candidate.reason !== undefined
        && (typeof candidate.reason !== "string" || candidate.reason.length > MAX_REASON_LENGTH))
    ) {
      return {
        ok: false,
        error: "etapes_simulation_invalides",
        initialState: definition.initialState,
        currentState,
        failedStep: index,
        transitions: completed,
      };
    }

    const step = candidate as unknown as WorkflowSimulationStep;
    const transition = definition.transitions.find(({ id }) => id === step.transitionId);
    let error: string | null = null;
    if (!transition) error = "transition_introuvable";
    else if (transition.from !== currentState) error = "etat_source_inattendu";
    else if (!step.actorPermissions.includes(transition.requiredPermission)) error = "permission_requise";
    else if (transition.reasonRequired && (step.reason?.trim().length ?? 0) < 5) error = "motif_requis";
    else if (
      transition.condition
      && !conditionMatches(transition.condition, step.context ?? {})
    ) {
      error = "condition_non_satisfaite";
    }

    if (error || !transition) {
      return {
        ok: false,
        error: error ?? "transition_introuvable",
        initialState: definition.initialState,
        currentState,
        failedStep: index,
        transitions: completed,
      };
    }

    completed.push({ transitionId: transition.id, from: transition.from, to: transition.to });
    currentState = transition.to;
  }

  return {
    ok: true,
    initialState: definition.initialState,
    finalState: currentState,
    transitions: completed,
  };
}

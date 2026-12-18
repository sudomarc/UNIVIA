/**
 * Suivi de réussite étudiante, conseil académique, interventions (#460).
 *
 * Principes non négociables : aucun score opaque ni diagnostic
 * automatique, aucune sanction/exclusion/blocage/décision de
 * progression automatique fondée sur un signal. Les signaux sont
 * configurables, explicables (faits déclencheurs), versionnés et
 * désactivables ; seuils, responsabilités, conservation et accès sont
 * validés par l'établissement (ateliers + matrice de rôles) avant
 * activation. Notes d'accompagnement séparées du reporting général.
 */

export type AdvisingSettings = {
  enabled: boolean;
  /** Référence des ateliers métier validés avec l'établissement. */
  workshop_reference: string | null;
  /** Référence de la matrice de rôles/visibilité validée. */
  role_matrix_reference: string | null;
  /** Durée de conservation validée, en jours ; null = non décidée. */
  retention_days: number | null;
};

/**
 * Activation seulement après ateliers métier et matrice de rôles
 * validés, et durée de conservation décidée.
 */
export function validateAdvisingActivation(
  settings: AdvisingSettings
): { ok: true } | { ok: false; error: string } {
  if (!settings.enabled) return { ok: true };
  if (!(settings.workshop_reference ?? "").trim()) {
    return { ok: false, error: "ateliers_metier_non_valides" };
  }
  if (!(settings.role_matrix_reference ?? "").trim()) {
    return { ok: false, error: "matrice_roles_non_validee" };
  }
  if (
    settings.retention_days === null ||
    !Number.isInteger(settings.retention_days) ||
    settings.retention_days < 1
  ) {
    return { ok: false, error: "conservation_non_decidee" };
  }
  return { ok: true };
}

export type SignalSource =
  | "absences"
  | "progression"
  | "published_results"
  | "incomplete_admin_steps";

export type SignalRule = {
  source: SignalSource;
  version: number;
  status: "draft" | "approved" | "disabled";
  /** Seuil configuré par l'établissement ; jamais un score opaque. */
  threshold: number;
  /** Explication lisible des faits qui déclenchent le signal. */
  explanation: string;
  approved_by: string | null;
};

export function validateSignalRule(
  rule: SignalRule
): { ok: true } | { ok: false; error: string } {
  if (!Number.isInteger(rule.version) || rule.version < 1) {
    return { ok: false, error: "version_invalide" };
  }
  if (!Number.isFinite(rule.threshold) || rule.threshold < 0) {
    return { ok: false, error: "seuil_invalide" };
  }
  if (rule.explanation.trim().length < 10) {
    return { ok: false, error: "explication_requise" };
  }
  if (rule.status === "approved" && !rule.approved_by) {
    return { ok: false, error: "approbation_incomplete" };
  }
  return { ok: true };
}

export type SignalEvaluation =
  | { triggered: false }
  | {
      triggered: true;
      source: SignalSource;
      ruleVersion: number;
      /** Faits explicables ayant déclenché le signal, corrigeables. */
      facts: { observed: number; threshold: number; explanation: string };
      /** Un signal ne produit qu'une proposition d'accompagnement. */
      effect: "accompagnement_uniquement";
    };

/**
 * Évaluation d'un signal : seulement si règle approuvée et activée,
 * données fiables et autorisées. Le résultat explique les faits et ne
 * peut fonder aucune décision académique ou disciplinaire automatique.
 */
export function evaluateSignal(input: {
  rule: SignalRule;
  observed: number | null;
  dataReliableAndAuthorized: boolean;
}): SignalEvaluation {
  if (input.rule.status !== "approved") return { triggered: false };
  if (!validateSignalRule(input.rule).ok) return { triggered: false };
  if (!input.dataReliableAndAuthorized) return { triggered: false };
  if (input.observed === null || !Number.isFinite(input.observed)) {
    return { triggered: false };
  }
  if (input.observed < input.rule.threshold) return { triggered: false };
  return {
    triggered: true,
    source: input.rule.source,
    ruleVersion: input.rule.version,
    facts: {
      observed: input.observed,
      threshold: input.rule.threshold,
      explanation: input.rule.explanation,
    },
    effect: "accompagnement_uniquement",
  };
}

export type InterventionStatus =
  | "open"
  | "in_progress"
  | "waiting_student"
  | "closed"
  | "cancelled";

const INTERVENTION_TRANSITIONS: Record<
  InterventionStatus,
  readonly InterventionStatus[]
> = {
  open: ["in_progress", "cancelled"],
  in_progress: ["waiting_student", "closed", "cancelled"],
  waiting_student: ["in_progress", "closed", "cancelled"],
  closed: [],
  cancelled: [],
};

export function canTransitionIntervention(
  from: InterventionStatus,
  to: InterventionStatus
): boolean {
  return INTERVENTION_TRANSITIONS[from].includes(to);
}

/**
 * Visibilité d'un dossier : Direction/Admin, ou le référent assigné.
 * Les notes confidentielles ne sont jamais exposées au reporting
 * général ni aux rôles financiers.
 */
export function canViewInterventionCase(input: {
  role: string;
  advisorUserId: string | null;
  userId: string;
}): boolean {
  if (input.role === "director" || input.role === "admin") return true;
  return input.advisorUserId !== null && input.advisorUserId === input.userId;
}

export function interventionOverdue(input: {
  status: InterventionStatus;
  dueOn: string | null;
  today: string;
}): boolean {
  if (input.status === "closed" || input.status === "cancelled") return false;
  if (!input.dueOn) return false;
  return input.dueOn < input.today;
}

/** Résumé de suivi sans note confidentielle ni donnée nominative superflue. */
export function advisingSummary(
  cases: readonly { status: InterventionStatus; due_on: string | null }[],
  today: string
): { open: number; overdue: number; closed: number } {
  return {
    open: cases.filter(
      (c) => c.status !== "closed" && c.status !== "cancelled"
    ).length,
    overdue: cases.filter((c) =>
      interventionOverdue({ status: c.status, dueOn: c.due_on, today })
    ).length,
    closed: cases.filter((c) => c.status === "closed").length,
  };
}

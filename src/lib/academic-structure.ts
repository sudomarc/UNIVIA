/**
 * Generic academic structure helpers.
 *
 * These functions are deliberately pure: they hold no tenant state and never
 * read the database. API routes and UI use them to validate a program's chosen
 * pedagogical model and to compute draft results. LMD is only one model; no
 * default institutional threshold, credit count or period length is inferred.
 */

export const STRUCTURE_MODELS = [
  "lmd",
  "bts",
  "engineering",
  "university_diploma",
  "certificate",
  "custom",
] as const;

export type StructureModel = (typeof STRUCTURE_MODELS)[number];

export const PERIOD_TYPES = ["semester", "trimester", "term", "year", "custom"] as const;
export type PeriodType = (typeof PERIOD_TYPES)[number];

export type StructureModelDefinition = {
  id: StructureModel;
  label: string;
  description: string;
  usesLmdLevels: boolean;
  usesCredits: boolean;
  allowedPeriodTypes: readonly PeriodType[];
  defaultPeriodLabel: string;
};

export const STRUCTURE_MODEL_DEFINITIONS: Record<StructureModel, StructureModelDefinition> = {
  lmd: {
    id: "lmd",
    label: "LMD",
    description: "Licence, Master, Doctorat organisés en semestres et crédits ECTS.",
    usesLmdLevels: true,
    usesCredits: true,
    allowedPeriodTypes: ["semester"],
    defaultPeriodLabel: "Semestre",
  },
  bts: {
    id: "bts",
    label: "BTS",
    description: "Brevet de technicien supérieur organisé en semestres ou en années.",
    usesLmdLevels: false,
    usesCredits: false,
    allowedPeriodTypes: ["semester", "year", "term"],
    defaultPeriodLabel: "Semestre",
  },
  engineering: {
    id: "engineering",
    label: "Formation d'ingénieur",
    description: "Cycle d'ingénieur avec périodes et crédits configurables.",
    usesLmdLevels: false,
    usesCredits: true,
    allowedPeriodTypes: ["semester", "trimester", "year"],
    defaultPeriodLabel: "Semestre",
  },
  university_diploma: {
    id: "university_diploma",
    label: "Diplôme universitaire",
    description: "Diplôme propre à l'établissement, sans structure LMD imposée.",
    usesLmdLevels: false,
    usesCredits: false,
    allowedPeriodTypes: ["semester", "trimester", "term", "year", "custom"],
    defaultPeriodLabel: "Période",
  },
  certificate: {
    id: "certificate",
    label: "Certificat",
    description: "Parcours court ou certifiant, organisé librement.",
    usesLmdLevels: false,
    usesCredits: false,
    allowedPeriodTypes: ["term", "custom", "year"],
    defaultPeriodLabel: "Session",
  },
  custom: {
    id: "custom",
    label: "Structure personnalisée",
    description: "Organisation définie par l'établissement, sans modèle imposé.",
    usesLmdLevels: false,
    usesCredits: false,
    allowedPeriodTypes: ["semester", "trimester", "term", "year", "custom"],
    defaultPeriodLabel: "Période",
  },
};

export function isStructureModel(value: unknown): value is StructureModel {
  return typeof value === "string" && (STRUCTURE_MODELS as readonly string[]).includes(value);
}

export function isPeriodType(value: unknown): value is PeriodType {
  return typeof value === "string" && (PERIOD_TYPES as readonly string[]).includes(value);
}

export function structureDefinition(model: StructureModel): StructureModelDefinition {
  return STRUCTURE_MODEL_DEFINITIONS[model];
}

export type ProgramStructureInput = {
  structure_model: unknown;
  degree_type: unknown;
  lmd_level_id?: unknown;
  total_credits?: unknown;
  duration_periods?: unknown;
  structure_config?: unknown;
};

export type ProgramStructureValidation =
  | { ok: true; model: StructureModel; usesLmdLevels: boolean; usesCredits: boolean }
  | { ok: false; error: string };

/**
 * Validate only what the selected model actually requires. A non-LMD program
 * must never be rejected for missing LMD levels or credits.
 */
export function validateProgramStructure(input: ProgramStructureInput): ProgramStructureValidation {
  if (!isStructureModel(input.structure_model)) {
    return { ok: false, error: "structure_pedagogique_invalide" };
  }
  const model = input.structure_model;
  const definition = structureDefinition(model);

  if (typeof input.degree_type !== "string" || input.degree_type.trim().length < 2) {
    return { ok: false, error: "type_diplome_requis" };
  }

  if (definition.usesLmdLevels) {
    if (typeof input.lmd_level_id !== "string" || !input.lmd_level_id) {
      return { ok: false, error: "niveau_lmd_requis" };
    }
  }

  if (input.total_credits !== undefined && input.total_credits !== null) {
    if (typeof input.total_credits !== "number" || !Number.isInteger(input.total_credits) ||
        input.total_credits < 0 || input.total_credits > 2000) {
      return { ok: false, error: "credits_invalides" };
    }
    if (!definition.usesCredits && input.total_credits > 0) {
      // The value is allowed (some custom models still track credits) but the
      // model does not require it; keep validation permissive.
    }
  }

  if (input.duration_periods !== undefined && input.duration_periods !== null) {
    if (typeof input.duration_periods !== "number" || !Number.isInteger(input.duration_periods) ||
        input.duration_periods < 1 || input.duration_periods > 60) {
      return { ok: false, error: "duree_invalide" };
    }
  }

  if (input.structure_config !== undefined && input.structure_config !== null) {
    if (typeof input.structure_config !== "object" || Array.isArray(input.structure_config)) {
      return { ok: false, error: "configuration_structure_invalide" };
    }
  }

  return { ok: true, model, usesLmdLevels: definition.usesLmdLevels, usesCredits: definition.usesCredits };
}

export function periodTypeAllowed(model: StructureModel, periodType: unknown): boolean {
  return isPeriodType(periodType) && structureDefinition(model).allowedPeriodTypes.includes(periodType);
}

export function validatePeriodInput(input: {
  period_type: unknown;
  start_date: unknown;
  end_date: unknown;
  label?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!isPeriodType(input.period_type)) return { ok: false, error: "type_periode_invalide" };
  if (typeof input.start_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.start_date)) {
    return { ok: false, error: "date_debut_invalide" };
  }
  if (typeof input.end_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.end_date)) {
    return { ok: false, error: "date_fin_invalide" };
  }
  if (input.end_date < input.start_date) return { ok: false, error: "periode_dates_incoherentes" };
  if (input.label !== undefined &&
      (typeof input.label !== "string" || input.label.trim().length === 0 || input.label.trim().length > 160)) {
    return { ok: false, error: "libelle_periode_invalide" };
  }
  return { ok: true };
}

export type AcademicRuleValues = {
  allow_credit_compensation: boolean;
  compensation_threshold: number;
  max_compensated_credits: number;
  allow_makeup_exams: boolean;
  makeup_grade_cap: number;
  allow_repeat_year: boolean;
  max_repeat_count: number;
  min_credits_to_progress: number;
  require_all_mandatory_ue: boolean;
  ue_validation_threshold: number;
  ec_validation_threshold: number;
  enrollment_deadline_days: number;
  grade_submission_deadline_days: number;
};

export type AcademicRuleValuesNullable = {
  allow_credit_compensation: boolean | null;
  compensation_threshold: number | null;
  max_compensated_credits: number | null;
  allow_makeup_exams: boolean | null;
  makeup_grade_cap: number | null;
  allow_repeat_year: boolean | null;
  max_repeat_count: number | null;
  min_credits_to_progress: number | null;
  require_all_mandatory_ue: boolean | null;
  ue_validation_threshold: number | null;
  ec_validation_threshold: number | null;
  enrollment_deadline_days: number | null;
  grade_submission_deadline_days: number | null;
};

const RULE_BOOLEAN_FIELDS = [
  "allow_credit_compensation",
  "allow_makeup_exams",
  "allow_repeat_year",
  "require_all_mandatory_ue",
] as const;
const RULE_NUMBER_FIELDS = [
  "compensation_threshold",
  "max_compensated_credits",
  "makeup_grade_cap",
  "max_repeat_count",
  "min_credits_to_progress",
  "ue_validation_threshold",
  "ec_validation_threshold",
  "enrollment_deadline_days",
  "grade_submission_deadline_days",
] as const;

/** A rule set is only usable when every institutional choice is explicit. */
export function isAcademicRuleComplete(rule: AcademicRuleValuesNullable | null | undefined): rule is AcademicRuleValues {
  if (!rule) return false;
  return RULE_BOOLEAN_FIELDS.every((field) => typeof rule[field] === "boolean") &&
    RULE_NUMBER_FIELDS.every((field) => typeof rule[field] === "number" && Number.isFinite(rule[field]));
}

export type GradeInput = {
  score: number;
  maxScore: number;
  coefficient: number;
  weight?: number | null;
};

export type GradeAverage =
  | { ok: true; average: number; weight: number }
  | { ok: false; error: "aucune_note" | "note_invalide" | "bareme_invalide" | "note_hors_bareme" };

/**
 * Effective weight of one assessment component: the coefficient, optionally
 * scaled by a percentage weight. A component with an explicit weight of 0 (or a
 * negative one) carries no weight at all and must never fall back to its raw
 * coefficient, otherwise a "not counted" component would still move the average.
 */
export function componentWeight(coefficient: number, weight?: number | null): number {
  const base = Number.isFinite(coefficient) && coefficient > 0 ? coefficient : 0;
  if (weight === undefined || weight === null) return base;
  if (!Number.isFinite(weight) || weight < 0) return 0;
  return base * (weight / 100);
}

/**
 * Plain weighted average of a grade group on the 20-point scale, or null when
 * the group carries no usable weight. Used both for the overall average and for
 * per-unit validation so both always apply the exact same rule.
 */
export function averageOfGrades(grades: readonly GradeInput[]): number | null {
  let weighted = 0;
  let totalWeight = 0;
  for (const grade of grades) {
    if (!Number.isFinite(grade.score) || !Number.isFinite(grade.maxScore) || grade.maxScore <= 0) continue;
    if (grade.score < 0 || grade.score > grade.maxScore) continue;
    const weight = componentWeight(grade.coefficient, grade.weight);
    if (weight <= 0) continue;
    weighted += (grade.score / grade.maxScore) * 20 * weight;
    totalWeight += weight;
  }
  if (totalWeight <= 0) return null;
  return Math.round((weighted / totalWeight) * 100) / 100;
}

/**
 * Compute a weighted average on a 20-point scale from explicit coefficients.
 * No grade is invented: an empty list or a zero weight is an error.
 */
export function computeWeightedAverage(grades: readonly GradeInput[]): GradeAverage {
  if (grades.length === 0) return { ok: false, error: "aucune_note" };
  let weighted = 0;
  let totalWeight = 0;
  for (const grade of grades) {
    if (!Number.isFinite(grade.score) || grade.score < 0) return { ok: false, error: "note_invalide" };
    if (!Number.isFinite(grade.maxScore) || grade.maxScore <= 0) return { ok: false, error: "bareme_invalide" };
    if (grade.score > grade.maxScore) return { ok: false, error: "note_hors_bareme" };
    const weight = componentWeight(grade.coefficient, grade.weight);
    if (weight <= 0) continue;
    weighted += (grade.score / grade.maxScore) * 20 * weight;
    totalWeight += weight;
  }
  if (totalWeight === 0) return { ok: false, error: "aucune_note" };
  return { ok: true, average: Math.round((weighted / totalWeight) * 100) / 100, weight: totalWeight };
}

export type ResultDecision = "admitted" | "repeating" | "deferred" | "graduated" | "withdrawn";

export type ResultComputation =
  | { ok: false; error: "regles_incompletes" | "aucune_note" | "note_invalide" | "bareme_invalide" | "note_hors_bareme" }
  | {
      ok: true;
      average: number;
      creditsEarned: number;
      decision: ResultDecision;
      requiresManualDecision: boolean;
    };

/**
 * Compute a draft result. The output never becomes official by itself: the API
 * stores it as `calculated` and an explicit human validation is required before
 * publication. Missing rules block the calculation instead of applying defaults.
 */
export function computeResult(input: {
  grades: readonly GradeInput[];
  rules: AcademicRuleValuesNullable | null | undefined;
  attemptedCredits: number | null | undefined;
  mandatoryUnitsValidated: boolean;
}): ResultComputation {
  if (!isAcademicRuleComplete(input.rules)) return { ok: false, error: "regles_incompletes" };
  const average = computeWeightedAverage(input.grades);
  if (!average.ok) return average;
  if (!Number.isFinite(average.average)) return { ok: false, error: "note_invalide" };

  const credits = Math.max(0, input.attemptedCredits ?? 0);
  const validatedByAverage = average.average >= input.rules.ue_validation_threshold;
  const validated = validatedByAverage && (!input.rules.require_all_mandatory_ue || input.mandatoryUnitsValidated);
  const creditsEarned = validated ? credits : 0;
  const canProgress = creditsEarned >= input.rules.min_credits_to_progress;
  const decision: ResultDecision = validated && canProgress ? "admitted" : "deferred";

  return {
    ok: true,
    average: average.average,
    creditsEarned,
    decision,
    requiresManualDecision: !validated || !canProgress,
  };
}

/** Published results are immutable except through a recorded, authorized change. */
export function publishedResultRequiresReason(status: string, next: { status?: string; average?: number | null; credits_earned?: number | null; decision?: string | null }): boolean {
  if (status !== "published") return false;
  return next.status !== undefined || next.average !== undefined || next.credits_earned !== undefined || next.decision !== undefined;
}

export function validateResultChangeReason(reason: unknown): reason is string {
  return typeof reason === "string" && reason.trim().length >= 3 && reason.trim().length <= 1000;
}

export const RESULT_STATUSES = ["calculated", "validated", "published", "superseded"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export function isResultStatus(value: unknown): value is ResultStatus {
  return typeof value === "string" && (RESULT_STATUSES as readonly string[]).includes(value);
}

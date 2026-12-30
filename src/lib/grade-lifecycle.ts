/**
 * Évaluations et cycle de validation des notes (#185).
 *
 * États de note : présente, absence, dispense, note manquante — jamais
 * un zéro inventé pour une absence. Brouillon → soumission par
 * l'enseignant affecté → validation par la Scolarité/Direction.
 * Une note validée/publiée ne se corrige qu'avec autorisation et
 * motif, en nouvelle révision (l'ancienne est historisée, jamais
 * écrasée). Aucun barème universel : pondérations et maxima viennent
 * de la configuration approuvée de l'établissement.
 */

export type GradeState = "present" | "absent" | "dispense" | "manquante";

export const GRADE_STATES: readonly GradeState[] = [
  "present",
  "absent",
  "dispense",
  "manquante",
];

export function isGradeState(value: unknown): value is GradeState {
  return typeof value === "string" && GRADE_STATES.includes(value as GradeState);
}

export type GradeInputDecision =
  | { allowed: true; score: number | null }
  | { allowed: false; error: string };

/** Valide une saisie : bornes du barème configuré, états sans note. */
export function checkGradeInput(input: {
  gradeState: GradeState;
  score: unknown;
  maxScore: number;
}): GradeInputDecision {
  if (!Number.isFinite(input.maxScore) || input.maxScore <= 0) {
    return { allowed: false, error: "bareme_invalide" };
  }
  if (input.gradeState !== "present") {
    if (input.score !== undefined && input.score !== null && input.score !== "") {
      return { allowed: false, error: "note_interdite_pour_cet_etat" };
    }
    return { allowed: true, score: null };
  }
  // Présent sans note saisie : jamais un zéro inventé par conversion.
  if (
    input.score === undefined ||
    input.score === null ||
    (typeof input.score === "string" && input.score.trim() === "") ||
    (typeof input.score !== "number" && typeof input.score !== "string")
  ) {
    return { allowed: false, error: "note_invalide" };
  }
  const score = typeof input.score === "number" ? input.score : Number(input.score);
  if (!Number.isFinite(score) || score < 0) {
    return { allowed: false, error: "note_invalide" };
  }
  if (score > input.maxScore) {
    return { allowed: false, error: "note_hors_bareme" };
  }
  return { allowed: true, score };
}

export type WeightCoherence =
  | { state: "coherente"; total: number }
  | { state: "incomplete"; total: number }
  | { state: "incoherente"; total: number };

/**
 * Pondérations d'une UE/EC : si toutes sont configurées, leur somme
 * doit faire 100 ; une configuration partielle est signalée comme
 * incomplète, jamais complétée par une valeur inventée.
 */
export function assessWeights(weights: readonly (number | null)[]): WeightCoherence {
  const configured = weights.filter((weight): weight is number => weight !== null);
  const total = configured.reduce((sum, weight) => sum + weight, 0);
  const rounded = Math.round(total * 100) / 100;
  if (configured.length < weights.length) return { state: "incomplete", total: rounded };
  return rounded === 100
    ? { state: "coherente", total: rounded }
    : { state: "incoherente", total: rounded };
}

export type GradeTransitionDecision =
  | { allowed: true }
  | { allowed: false; error: string };

/** Validation d'une note soumise : Scolarité/Direction, pas l'auteur enseignant. */
export function checkGradeValidation(input: {
  role: string;
  status: string;
}): GradeTransitionDecision {
  if (!["registrar", "director", "admin"].includes(input.role)) {
    return { allowed: false, error: "role_non_autorise" };
  }
  if (input.status !== "submitted") {
    return { allowed: false, error: "note_non_soumise" };
  }
  return { allowed: true };
}

/** Correction d'une note déjà validée/publiée : motif obligatoire. */
export function checkGradeCorrection(input: {
  previousStatus: string | null;
  reason?: string | null;
}): GradeTransitionDecision {
  if (input.previousStatus !== "validated" && input.previousStatus !== "published") {
    return { allowed: true };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { allowed: false, error: "motif_correction_requis" };
  }
  return { allowed: true };
}

/**
 * Correction post-publication (#185) : chemin explicite, jamais un
 * écrasement. Seules la Scolarité et la Direction ouvrent la correction
 * (l'enseignant signale l'erreur, il ne modifie pas un résultat publié),
 * avec motif obligatoire. La correction naît `submitted` en nouvelle
 * révision ; l'ancienne note publiée reste en vigueur jusqu'à la
 * validation par une autre personne (séparation auteur/validateur).
 */
export function checkPostPublicationCorrection(input: {
  role: string;
  reason?: string | null;
  status: string;
}): GradeTransitionDecision {
  if (!["registrar", "director"].includes(input.role)) {
    return { allowed: false, error: "correction_post_publication_reservee" };
  }
  if (input.status !== "submitted") {
    return { allowed: false, error: "correction_post_publication_soumission_requise" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { allowed: false, error: "motif_correction_requis" };
  }
  return { allowed: true };
}

/**
 * Validation d'une correction remplaçant une note validée/publiée :
 * Scolarité/Direction/admin, jamais l'auteur de la correction.
 */
export function checkCorrectionValidation(input: {
  role: string;
  status: string;
  enteredBy: string | null;
  validatorId: string;
  previousStatus: string | null;
}): GradeTransitionDecision {
  const base = checkGradeValidation({ role: input.role, status: input.status });
  if (!base.allowed) return base;
  if (
    (input.previousStatus === "validated" || input.previousStatus === "published") &&
    input.enteredBy !== null &&
    input.enteredBy === input.validatorId
  ) {
    return { allowed: false, error: "validation_par_auteur_refusee" };
  }
  return { allowed: true };
}

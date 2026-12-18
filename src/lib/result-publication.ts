/**
 * Délibérations, publication des résultats et visibilité étudiant (#187).
 *
 * Séparation stricte : calcul provisoire → validation en délibération
 * (référence de procès-verbal si l'établissement l'exige) → publication.
 * Aucun résultat provisoire ou non publié n'est visible par l'étudiant,
 * et un étudiant ne voit que ses propres résultats publiés. La
 * dépublication exige un motif et reste historisée. Le relevé officiel
 * reste refusé tant que les modèles et règles ne sont pas validés
 * (OPEN-002, voir #386) : rien n'est présenté comme officiel sans
 * validation institutionnelle.
 */

export type ResultStatus = "calculated" | "validated" | "published" | "superseded";

export type ResultAction = "validate" | "publish" | "unpublish";

export type ResultTransitionDecision =
  | { allowed: true; to: ResultStatus }
  | { allowed: false; error: string };

const VALIDATE_ROLES = ["registrar", "director", "admin"];
const PUBLISH_ROLES = ["director", "admin"];

export function checkResultTransition(input: {
  action: ResultAction;
  role: string;
  status: string;
  reason?: string | null;
}): ResultTransitionDecision {
  if (input.action === "validate") {
    if (!VALIDATE_ROLES.includes(input.role)) {
      return { allowed: false, error: "role_non_autorise" };
    }
    if (input.status !== "calculated") {
      return { allowed: false, error: "resultat_non_calculable" };
    }
    return { allowed: true, to: "validated" };
  }
  if (input.action === "publish") {
    if (!PUBLISH_ROLES.includes(input.role)) {
      return { allowed: false, error: "role_non_autorise" };
    }
    if (input.status !== "validated") {
      return { allowed: false, error: "resultat_non_valide" };
    }
    return { allowed: true, to: "published" };
  }
  // unpublish
  if (!PUBLISH_ROLES.includes(input.role)) {
    return { allowed: false, error: "role_non_autorise" };
  }
  if (input.status !== "published") {
    return { allowed: false, error: "resultat_non_publie" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { allowed: false, error: "motif_requis" };
  }
  return { allowed: true, to: "validated" };
}

/** Visibilité portail étudiant : publié uniquement, et seulement le sien. */
export function isResultVisibleToStudent(
  result: { status: string; student_id: string },
  studentId: string
): boolean {
  return result.status === "published" && result.student_id === studentId;
}

export type RuleSnapshotInput = {
  id: string;
  rule_source?: string | null;
  validated_by?: string | null;
  validated_at?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
  [key: string]: unknown;
};

/**
 * Instantané des règles ayant produit le résultat : le calcul reste
 * rejouable et explicable même si la configuration évolue ensuite.
 * Seules les valeurs de règle sont conservées, aucune donnée élève.
 */
export function buildRuleSnapshot(rule: RuleSnapshotInput): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rule)) {
    if (value === undefined) continue;
    if (["student_id", "candidate_id"].includes(key)) continue;
    snapshot[key] = value;
  }
  return snapshot;
}

/** Référence de délibération/PV : bornée, jamais inventée si absente. */
export function normalizeDeliberationReference(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= 3 && trimmed.length <= 120 ? trimmed : null;
}

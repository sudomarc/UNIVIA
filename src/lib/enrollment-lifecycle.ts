/**
 * Cycle de vie des inscriptions administratives (#171).
 *
 * Statuts canoniques du workflow confirmé par l'issue : brouillon,
 * en attente, validé, suspendu, clôturé. Les statuts historiques
 * ('active', 'graduated', 'withdrawn', 'deferred') restent lisibles et
 * mappés, jamais réécrits en silence : l'historique annuel est préservé.
 *
 * Les transitions académiques relèvent de la Scolarité/Direction
 * (registrar, director, admin). Les permissions financières
 * (accountant) ne donnent aucun droit sur les inscriptions, et un
 * candidat admis n'est jamais inscrit automatiquement : aucune
 * transition n'est déclenchée par Admissions.
 */

export type EnrollmentStatus =
  | "draft"
  | "pending"
  | "validated"
  | "suspended"
  | "closed"
  // Statuts historiques conservés tels quels en base.
  | "active"
  | "graduated"
  | "withdrawn"
  | "deferred";

export const ENROLLMENT_STATUSES: readonly EnrollmentStatus[] = [
  "draft",
  "pending",
  "validated",
  "suspended",
  "closed",
  "active",
  "graduated",
  "withdrawn",
  "deferred",
];

/** Rôles autorisés à faire transiter une inscription (opération académique). */
export const ENROLLMENT_TRANSITION_ROLES: readonly string[] = [
  "registrar",
  "director",
  "admin",
];

/**
 * Transitions autorisées. 'active' (historique) équivaut à une
 * inscription validée en cours ; 'graduated'/'withdrawn'/'closed'
 * sont terminaux pour l'année concernée (une nouvelle année crée une
 * nouvelle inscription, sans écraser la précédente).
 */
const TRANSITIONS: Record<EnrollmentStatus, readonly EnrollmentStatus[]> = {
  draft: ["pending", "closed"],
  pending: ["validated", "draft", "closed"],
  validated: ["suspended", "closed"],
  active: ["suspended", "closed", "graduated", "withdrawn", "deferred"],
  suspended: ["validated", "active", "closed", "withdrawn"],
  deferred: ["pending", "closed", "withdrawn"],
  closed: [],
  graduated: [],
  withdrawn: [],
};

/** Transitions exigeant un motif écrit (décision traçable). */
const REASON_REQUIRED: ReadonlySet<EnrollmentStatus> = new Set([
  "suspended",
  "closed",
  "withdrawn",
]);

export function isEnrollmentStatus(value: unknown): value is EnrollmentStatus {
  return typeof value === "string" && ENROLLMENT_STATUSES.includes(value as EnrollmentStatus);
}

export function isTerminalEnrollmentStatus(status: EnrollmentStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export type EnrollmentTransitionDecision =
  | { allowed: true }
  | { allowed: false; error: string };

export function checkEnrollmentTransition(input: {
  role: string;
  from: EnrollmentStatus;
  to: EnrollmentStatus;
  reason?: string | null;
}): EnrollmentTransitionDecision {
  if (!ENROLLMENT_TRANSITION_ROLES.includes(input.role)) {
    return { allowed: false, error: "role_non_autorise" };
  }
  if (input.from === input.to) {
    return { allowed: false, error: "transition_sans_changement" };
  }
  if (!TRANSITIONS[input.from].includes(input.to)) {
    return { allowed: false, error: "transition_interdite" };
  }
  if (REASON_REQUIRED.has(input.to)) {
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (reason.length < 3 || reason.length > 500) {
      return { allowed: false, error: "motif_requis" };
    }
  }
  return { allowed: true };
}

/** Une inscription pédagogique exige une inscription administrative validée/en cours. */
export function canAttachPedagogicalEnrollment(status: EnrollmentStatus): boolean {
  return status === "validated" || status === "active";
}

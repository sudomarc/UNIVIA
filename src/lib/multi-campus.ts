/**
 * Multi-campus au sein d'un établissement (#437) : modèle dormant.
 *
 * Le tenant demeure l'établissement ; un campus n'est jamais un tenant
 * implicite et ne crée aucun accès inter-établissement. Le module reste
 * désactivé tant qu'un besoin réel d'établissement multi-campus n'est
 * pas validé et tracé. Les vues consolidées ne contournent jamais les
 * permissions de détail.
 */

export type CampusSettings = {
  enabled: boolean;
  validated_need_reference: string | null;
};

export function validateCampusActivation(
  settings: CampusSettings
): { ok: true } | { ok: false; error: string } {
  if (
    settings.enabled &&
    !(settings.validated_need_reference ?? "").trim()
  ) {
    return { ok: false, error: "besoin_multi_campus_non_valide" };
  }
  return { ok: true };
}

const CENTRAL_ROLES = new Set(["director", "admin"]);

export type CampusDelegation = {
  school_id: string;
  user_id: string;
  campus_id: string;
  valid_from: string; // YYYY-MM-DD
  valid_until: string | null;
  revoked_at: string | null;
};

export function delegationActive(
  delegation: CampusDelegation,
  date: string
): boolean {
  if (delegation.revoked_at) return false;
  if (date < delegation.valid_from) return false;
  if (delegation.valid_until && date > delegation.valid_until) return false;
  return true;
}

/**
 * Accès détail à un campus : rôle central explicite, ou délégation
 * locale active du même tenant. Module désactivé = aucun accès campus.
 */
export function canAccessCampus(input: {
  settings: CampusSettings;
  role: string;
  schoolId: string;
  userId: string;
  campus: { id: string; school_id: string };
  delegations: readonly CampusDelegation[];
  date: string;
}): boolean {
  if (!input.settings.enabled) return false;
  if (input.campus.school_id !== input.schoolId) return false;
  if (CENTRAL_ROLES.has(input.role)) return true;
  return input.delegations.some(
    (d) =>
      d.school_id === input.schoolId &&
      d.user_id === input.userId &&
      d.campus_id === input.campus.id &&
      delegationActive(d, input.date)
  );
}

/**
 * Vue consolidée : autorisée au rôle central ou sur le périmètre délégué,
 * mais elle ne donne jamais le détail d'un campus non délégué.
 */
export function consolidatedCampusIds(input: {
  settings: CampusSettings;
  role: string;
  schoolId: string;
  userId: string;
  campuses: readonly { id: string; school_id: string }[];
  delegations: readonly CampusDelegation[];
  date: string;
}): string[] {
  return input.campuses
    .filter((campus) => canAccessCampus({ ...input, campus }))
    .map((campus) => campus.id);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Transfert entre campus du même tenant : historisé, motivé, sans
 * duplication d'identité, de matricule ou de compte financier.
 */
export function validateCampusTransfer(input: {
  schoolId: string;
  fromCampus: { id: string; school_id: string } | null;
  toCampus: { id: string; school_id: string };
  reason: string;
  effectiveOn: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.toCampus.school_id !== input.schoolId) {
    return { ok: false, error: "campus_hors_tenant" };
  }
  if (input.fromCampus && input.fromCampus.school_id !== input.schoolId) {
    return { ok: false, error: "campus_hors_tenant" };
  }
  if (input.fromCampus && input.fromCampus.id === input.toCampus.id) {
    return { ok: false, error: "meme_campus" };
  }
  if (!DATE.test(input.effectiveOn)) {
    return { ok: false, error: "date_effet_invalide" };
  }
  const reason = (input.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "motif_requis" };
  }
  return { ok: true };
}

/**
 * Conflit inter-campus avec temps de déplacement : seulement si la
 * règle est validée par l'établissement (minutes non nulles).
 */
export function travelTimeConflict(input: {
  previousEndsAt: string;
  nextStartsAt: string;
  sameCampus: boolean;
  validatedTravelMinutes: number | null;
}): boolean {
  if (input.sameCampus) return false;
  if (input.validatedTravelMinutes === null) return false;
  const gapMinutes =
    (Date.parse(input.nextStartsAt) - Date.parse(input.previousEndsAt)) /
    60_000;
  if (Number.isNaN(gapMinutes)) return false;
  return gapMinutes < input.validatedTravelMinutes;
}

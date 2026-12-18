/**
 * Services de campus (#440) : résidences, transport, restauration.
 *
 * Modules optionnels dormants, activables indépendamment, uniquement
 * lorsqu'un établissement a validé le besoin, la responsabilité
 * opérationnelle et les règles du service. Tarifs, réservations et
 * pénalités ne sont jamais supposés : sans règle approuvée, aucun
 * montant n'est produit. Les données sensibles (résidence,
 * déplacements) restent limitées aux rôles nécessaires.
 */

export type CampusServiceKind = "residence" | "transport" | "restauration";

export const CAMPUS_SERVICE_KINDS: readonly CampusServiceKind[] = [
  "residence",
  "transport",
  "restauration",
];

export function isCampusServiceKind(
  value: unknown
): value is CampusServiceKind {
  return (
    typeof value === "string" &&
    (CAMPUS_SERVICE_KINDS as readonly string[]).includes(value)
  );
}

export type CampusServiceSettings = {
  service: CampusServiceKind;
  enabled: boolean;
  validated_need_reference: string | null;
  /** Rôle propriétaire fonctionnel du service, ex. "director". */
  owner_role: string | null;
};

/**
 * Activation seulement si besoin validé par l'établissement et
 * propriétaire fonctionnel désigné. Chaque service est indépendant.
 */
export function validateCampusServiceActivation(
  settings: CampusServiceSettings
): { ok: true } | { ok: false; error: string } {
  if (!settings.enabled) return { ok: true };
  if (!(settings.validated_need_reference ?? "").trim()) {
    return { ok: false, error: "besoin_service_non_valide" };
  }
  if (!(settings.owner_role ?? "").trim()) {
    return { ok: false, error: "proprietaire_service_manquant" };
  }
  return { ok: true };
}

export type ServiceRule = {
  status: "draft" | "approved";
  /** Tarif en GNF ; null = non décidé, aucun montant inventé. */
  tariff_gnf: number | null;
  /** Pénalité en GNF ; null = désactivée. */
  penalty_gnf: number | null;
  approved_by: string | null;
};

export function validateServiceRule(
  rule: ServiceRule
): { ok: true } | { ok: false; error: string } {
  for (const amount of [rule.tariff_gnf, rule.penalty_gnf]) {
    if (amount !== null && (!Number.isInteger(amount) || amount < 0)) {
      return { ok: false, error: "montant_invalide" };
    }
  }
  if (rule.status === "approved" && !rule.approved_by) {
    return { ok: false, error: "approbation_incomplete" };
  }
  return { ok: true };
}

/**
 * Montant facturable : null tant que la règle n'est pas approuvée ou
 * que le tarif n'est pas décidé. Jamais de tarif supposé.
 */
export function serviceTariffGnf(rule: ServiceRule): number | null {
  if (rule.status !== "approved") return null;
  return rule.tariff_gnf;
}

export function servicePenaltyGnf(rule: ServiceRule): number {
  if (rule.status !== "approved" || rule.penalty_gnf === null) return 0;
  return rule.penalty_gnf;
}

export type ServiceResource = {
  service: CampusServiceKind;
  capacity: number;
  occupied: number;
  status: "active" | "maintenance" | "closed" | "archived";
};

/**
 * Affectation autorisée seulement si le service est activé, la
 * ressource active et la capacité non atteinte. La concurrence est
 * tranchée côté base (compteur borné + mise à jour atomique).
 */
export function checkServiceAssignment(input: {
  settings: CampusServiceSettings;
  resource: ServiceResource;
  memberAuthorized: boolean;
  alreadyAssigned: boolean;
}): { allowed: true } | { allowed: false; error: string } {
  if (input.settings.service !== input.resource.service) {
    return { allowed: false, error: "service_incoherent" };
  }
  if (!input.settings.enabled) {
    return { allowed: false, error: "module_desactive" };
  }
  if (!input.memberAuthorized) {
    return { allowed: false, error: "usager_non_autorise" };
  }
  if (input.alreadyAssigned) {
    return { allowed: false, error: "affectation_existante" };
  }
  if (input.resource.status !== "active") {
    return { allowed: false, error: "ressource_indisponible" };
  }
  if (
    !Number.isInteger(input.resource.capacity) ||
    input.resource.capacity < 1 ||
    input.resource.occupied < 0
  ) {
    return { allowed: false, error: "capacite_invalide" };
  }
  if (input.resource.occupied >= input.resource.capacity) {
    return { allowed: false, error: "capacite_atteinte" };
  }
  return { allowed: true };
}

/**
 * Données sensibles (adresse de résidence, affectation, déplacements) :
 * Direction/Admin, propriétaire du service, ou l'usager lui-même.
 */
export function canViewSensitiveAssignment(input: {
  role: string;
  ownerRole: string | null;
  isSelf: boolean;
}): boolean {
  if (input.isSelf) return true;
  if (input.role === "director" || input.role === "admin") return true;
  return input.ownerRole !== null && input.role === input.ownerRole;
}

/** Taux d'occupation borné, sans valeur inventée si capacité absente. */
export function occupancyRate(resource: ServiceResource): number | null {
  if (!Number.isInteger(resource.capacity) || resource.capacity < 1) {
    return null;
  }
  return Math.min(1, Math.max(0, resource.occupied / resource.capacity));
}

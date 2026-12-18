/**
 * Bibliothèque universitaire (#439) : module optionnel dormant.
 *
 * Activé uniquement pour les établissements qui le demandent. Règles de
 * prêt et pénalités désactivées tant qu'elles ne sont pas approuvées par
 * l'établissement. Prêts/retours historisés, disponibilité cohérente,
 * ressources numériques soumises aux licences. Aucun contenu hébergé ou
 * redistribué sans droits.
 */

export type LibrarySettings = {
  enabled: boolean;
  validated_need_reference: string | null;
};

export function validateLibraryActivation(
  settings: LibrarySettings
): { ok: true } | { ok: false; error: string } {
  if (settings.enabled && !(settings.validated_need_reference ?? "").trim()) {
    return { ok: false, error: "besoin_bibliotheque_non_valide" };
  }
  return { ok: true };
}

export type CopyStatus =
  | "available"
  | "on_loan"
  | "reserved"
  | "lost"
  | "repair"
  | "archived";

export type LoanRule = {
  status: "draft" | "approved";
  loan_days: number;
  max_concurrent_loans: number;
  /** Pénalité par jour de retard ; null = désactivée. */
  penalty_per_day_gnf: number | null;
  approved_by: string | null;
};

export function validateLoanRule(
  rule: LoanRule
): { ok: true } | { ok: false; error: string } {
  if (!Number.isInteger(rule.loan_days) || rule.loan_days < 1 || rule.loan_days > 365) {
    return { ok: false, error: "duree_pret_invalide" };
  }
  if (
    !Number.isInteger(rule.max_concurrent_loans) ||
    rule.max_concurrent_loans < 1 ||
    rule.max_concurrent_loans > 100
  ) {
    return { ok: false, error: "quota_pret_invalide" };
  }
  if (
    rule.penalty_per_day_gnf !== null &&
    (!Number.isInteger(rule.penalty_per_day_gnf) || rule.penalty_per_day_gnf < 0)
  ) {
    return { ok: false, error: "penalite_invalide" };
  }
  if (rule.status === "approved" && !rule.approved_by) {
    return { ok: false, error: "approbation_incomplete" };
  }
  return { ok: true };
}

/**
 * Prêt autorisé seulement si module activé, exemplaire disponible,
 * adhérent autorisé, règle approuvée et quota non atteint. La
 * concurrence est tranchée côté base (version optimiste + unicité).
 */
export function checkLoan(input: {
  settings: LibrarySettings;
  copyStatus: CopyStatus;
  memberAuthorized: boolean;
  rule: LoanRule;
  activeLoanCount: number;
}): { allowed: true; dueInDays: number } | { allowed: false; error: string } {
  if (!input.settings.enabled) return { allowed: false, error: "module_desactive" };
  if (input.copyStatus !== "available") {
    return { allowed: false, error: "exemplaire_indisponible" };
  }
  if (!input.memberAuthorized) return { allowed: false, error: "adherent_non_autorise" };
  const valid = validateLoanRule(input.rule);
  if (!valid.ok) return { allowed: false, error: valid.error };
  if (input.rule.status !== "approved") {
    return { allowed: false, error: "regle_pret_non_approuvee" };
  }
  if (input.activeLoanCount >= input.rule.max_concurrent_loans) {
    return { allowed: false, error: "quota_pret_atteint" };
  }
  return { allowed: true, dueInDays: input.rule.loan_days };
}

/**
 * Pénalité de retard : zéro tant que la règle n'est pas approuvée ou la
 * pénalité désactivée — jamais de montant inventé.
 */
export function latePenaltyGnf(input: {
  rule: LoanRule;
  dueAt: string;
  returnedAt: string;
}): number {
  if (input.rule.status !== "approved") return 0;
  if (input.rule.penalty_per_day_gnf === null) return 0;
  const lateMs = Date.parse(input.returnedAt) - Date.parse(input.dueAt);
  if (Number.isNaN(lateMs) || lateMs <= 0) return 0;
  const lateDays = Math.ceil(lateMs / 86_400_000);
  return lateDays * input.rule.penalty_per_day_gnf;
}

export type Reservation = {
  member_id: string;
  created_at: string;
  status: "waiting" | "fulfilled" | "cancelled" | "expired";
};

/** File de réservation : premier arrivé, premier servi, sans doublon. */
export function nextReservation(
  reservations: readonly Reservation[]
): Reservation | null {
  const waiting = reservations
    .filter((r) => r.status === "waiting")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  return waiting[0] ?? null;
}

export function canReserve(
  reservations: readonly Reservation[],
  memberId: string,
  copyStatus: CopyStatus
): boolean {
  if (copyStatus === "available" || copyStatus === "archived" || copyStatus === "lost") {
    return false;
  }
  return !reservations.some(
    (r) => r.member_id === memberId && r.status === "waiting"
  );
}

/** Ressource numérique : licence valide et périmètre d'accès respecté. */
export function canAccessDigitalResource(input: {
  licenceExpiresAt: string | null;
  accessScope: "students" | "teachers" | "all_members";
  memberKind: "student" | "teacher" | "staff";
  now: string;
}): boolean {
  if (input.licenceExpiresAt && input.licenceExpiresAt <= input.now) {
    return false;
  }
  if (input.accessScope === "all_members") return true;
  if (input.accessScope === "students") return input.memberKind === "student";
  return input.memberKind === "teacher";
}

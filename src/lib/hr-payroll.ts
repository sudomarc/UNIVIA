/**
 * RH et rémunération du personnel (#436), séparés de la comptabilité
 * étudiante.
 *
 * Aucune formule de paie n'est inférée : un calcul exige une règle
 * approuvée et versionnée, avec référence de décision. La règle
 * « tarif sur deux heures » (#350) n'est pas approuvée et reste donc
 * inactive. Une période clôturée conserve un snapshot immuable ; toute
 * correction crée une opération historisée.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type StaffContract = {
  teacher_id: string;
  starts_on: string;
  ends_on: string | null;
  status: "draft" | "active" | "ended";
};

export function validateStaffContract(
  contract: StaffContract,
  existing: readonly StaffContract[]
): { ok: true } | { ok: false; error: string } {
  if (!DATE.test(contract.starts_on)) return { ok: false, error: "debut_invalide" };
  if (contract.ends_on !== null && !DATE.test(contract.ends_on)) {
    return { ok: false, error: "fin_invalide" };
  }
  if (contract.ends_on && contract.ends_on < contract.starts_on) {
    return { ok: false, error: "periode_invalide" };
  }
  if (contract.status === "active") {
    const overlap = existing.some(
      (other) =>
        other.teacher_id === contract.teacher_id &&
        other.status === "active" &&
        (other.ends_on === null || other.ends_on >= contract.starts_on) &&
        (contract.ends_on === null || contract.ends_on >= other.starts_on)
    );
    if (overlap) return { ok: false, error: "contrat_actif_chevauchant" };
  }
  return { ok: true };
}

export type PayRule = {
  version: number;
  /** Heures de référence du tarif (1 = tarif horaire actuel). */
  reference_hours: number;
  rate_gnf: number;
  status: "draft" | "approved" | "retired";
  approved_by: string | null;
  approved_at: string | null;
  decision_reference: string | null;
};

export function validatePayRule(
  rule: PayRule
): { ok: true } | { ok: false; error: string } {
  if (!Number.isInteger(rule.version) || rule.version < 1) {
    return { ok: false, error: "version_invalide" };
  }
  if (
    !Number.isFinite(rule.reference_hours) ||
    rule.reference_hours <= 0 ||
    rule.reference_hours > 24
  ) {
    return { ok: false, error: "reference_heures_invalide" };
  }
  if (!Number.isInteger(rule.rate_gnf) || rule.rate_gnf < 0) {
    return { ok: false, error: "tarif_invalide" };
  }
  if (rule.status === "approved") {
    if (!rule.approved_by || !rule.approved_at) {
      return { ok: false, error: "approbation_incomplete" };
    }
    // Toute référence autre qu'une heure exige une décision explicite
    // tracée (#350 : la référence deux heures n'est pas approuvée).
    if (
      rule.reference_hours !== 1 &&
      !(rule.decision_reference ?? "").trim()
    ) {
      return { ok: false, error: "decision_metier_requise" };
    }
  }
  return { ok: true };
}

export type PayableActivity = {
  hours: number;
  validated: boolean;
  attendance_status?: "present" | "absent" | "cancelled";
};

/**
 * Montant en GNF entier, activités validées uniquement. Refuse toute
 * règle non approuvée : aucun calcul sur une règle en brouillon.
 */
export function computePayrollAmountGnf(
  rule: PayRule,
  activities: readonly PayableActivity[]
): { ok: true; total_hours: number; amount_gnf: number } | { ok: false; error: string } {
  const valid = validatePayRule(rule);
  if (!valid.ok) return valid;
  if (rule.status !== "approved") {
    return { ok: false, error: "regle_non_approuvee" };
  }
  let hundredths = 0;
  for (const activity of activities) {
    if (
      !activity.validated ||
      activity.attendance_status === "absent" ||
      activity.attendance_status === "cancelled"
    ) {
      continue;
    }
    if (!Number.isFinite(activity.hours) || activity.hours <= 0) continue;
    hundredths += Math.round(activity.hours * 100);
  }
  const amount = Math.round(
    (hundredths * rule.rate_gnf) / (100 * rule.reference_hours)
  );
  return { ok: true, total_hours: hundredths / 100, amount_gnf: amount };
}

export type PayrollPeriodStatus = "draft" | "validated" | "closed";

export function checkPayrollPeriodTransition(input: {
  from: PayrollPeriodStatus;
  to: PayrollPeriodStatus;
  actorId: string;
  preparedBy: string | null;
  hasSnapshot: boolean;
}): { allowed: true } | { allowed: false; error: string } {
  if (input.from === "closed") {
    // Immuable : corriger par opération historisée, jamais rouvrir.
    return { allowed: false, error: "periode_cloturee_immuable" };
  }
  if (input.from === "draft" && input.to === "validated") {
    if (input.preparedBy && input.preparedBy === input.actorId) {
      return { allowed: false, error: "validateur_doit_differer" };
    }
    return { allowed: true };
  }
  if (input.from === "validated" && input.to === "closed") {
    if (!input.hasSnapshot) return { allowed: false, error: "snapshot_requis" };
    return { allowed: true };
  }
  return { allowed: false, error: "transition_interdite" };
}

/**
 * Bulletins et montants individuels : rôles habilités configurés par
 * l'établissement, plus la personne concernée. Jamais les autres
 * enseignants.
 */
export function canViewPayslip(input: {
  role: string;
  actorTeacherId: string | null;
  payslipTeacherId: string;
  authorizedRoles: readonly string[];
}): boolean {
  if (input.actorTeacherId && input.actorTeacherId === input.payslipTeacherId) {
    return true;
  }
  return input.authorizedRoles.includes(input.role);
}

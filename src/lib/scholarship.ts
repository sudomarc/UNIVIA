/**
 * Bourses, réductions et exonérations (#314).
 *
 * Séparation stricte : la Direction (rôle director uniquement) décide,
 * la comptabilité applique à l'obligation et consulte le détail.
 * Admin, accountant, registrar, teacher sont refusés pour décider.
 * Aucun remboursement espèces : un trop-perçu suit le crédit étudiant.
 */

export type ScholarshipKind = "bourse" | "reduction" | "exoneration";
export type ScholarshipStatus = "active" | "revoked" | "expired";

export type ScholarshipDecisionInput = {
  kind?: unknown;
  percentage?: unknown;
  amount_gnf?: unknown;
  reason?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
  funder?: unknown;
};

export type ScholarshipDecision = {
  kind: ScholarshipKind;
  percentage: number | null;
  amountGnf: number | null;
  reason: string;
  validFrom: string | null;
  validTo: string | null;
  funder: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseScholarshipDecision(
  input: ScholarshipDecisionInput
): { ok: true; decision: ScholarshipDecision } | { ok: false; error: string } {
  if (input.kind !== "bourse" && input.kind !== "reduction" && input.kind !== "exoneration") {
    return { ok: false, error: "type_avantage_invalide" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "motif_decision_requis" };
  }
  const hasPercentage = input.percentage !== undefined && input.percentage !== null;
  const hasAmount = input.amount_gnf !== undefined && input.amount_gnf !== null;
  if (hasPercentage === hasAmount) {
    return { ok: false, error: "montant_ou_pourcentage_requis" };
  }
  let percentage: number | null = null;
  let amountGnf: number | null = null;
  if (hasPercentage) {
    if (
      typeof input.percentage !== "number" ||
      !Number.isFinite(input.percentage) ||
      input.percentage <= 0 ||
      input.percentage > 100
    ) {
      return { ok: false, error: "pourcentage_invalide" };
    }
    percentage = input.percentage;
  } else {
    if (
      typeof input.amount_gnf !== "number" ||
      !Number.isSafeInteger(input.amount_gnf) ||
      input.amount_gnf <= 0
    ) {
      return { ok: false, error: "montant_avantage_invalide" };
    }
    amountGnf = input.amount_gnf;
  }
  const validFrom =
    input.valid_from === undefined || input.valid_from === null ? null : input.valid_from;
  const validTo =
    input.valid_to === undefined || input.valid_to === null ? null : input.valid_to;
  for (const value of [validFrom, validTo]) {
    if (value !== null && (typeof value !== "string" || !ISO_DATE.test(value))) {
      return { ok: false, error: "periode_validite_invalide" };
    }
  }
  if (validFrom && validTo && (validFrom as string) > (validTo as string)) {
    return { ok: false, error: "periode_validite_invalide" };
  }
  const funder =
    typeof input.funder === "string" && input.funder.trim()
      ? input.funder.trim().slice(0, 160)
      : null;
  return {
    ok: true,
    decision: {
      kind: input.kind,
      percentage,
      amountGnf,
      reason,
      validFrom: validFrom as string | null,
      validTo: validTo as string | null,
      funder,
    },
  };
}

/**
 * Montant de l'avantage sur une obligation : pourcentage arrondi à
 * l'entier inférieur, montant fixe plafonné au reste dû. Distingue
 * tarif initial, avantage accordé et reste dû.
 */
export function scholarshipAmountForFee(input: {
  feeAmountGnf: number;
  percentage: number | null;
  amountGnf: number | null;
}): { initial_gnf: number; advantage_gnf: number; remaining_gnf: number } {
  const initial = Math.max(0, Math.floor(input.feeAmountGnf));
  const raw =
    input.percentage !== null
      ? Math.floor((initial * input.percentage) / 100)
      : Math.max(0, Math.floor(input.amountGnf ?? 0));
  const advantage = Math.min(initial, raw);
  return {
    initial_gnf: initial,
    advantage_gnf: advantage,
    remaining_gnf: initial - advantage,
  };
}

export function isScholarshipApplicable(input: {
  status: ScholarshipStatus;
  validFrom: string | null;
  validTo: string | null;
  onDate: string;
}): boolean {
  if (input.status !== "active") return false;
  if (input.validFrom && input.onDate < input.validFrom) return false;
  if (input.validTo && input.onDate > input.validTo) return false;
  return true;
}

/** Chevauchement de deux décisions actives sur la même période. */
export function scholarshipPeriodsOverlap(
  a: { validFrom: string | null; validTo: string | null },
  b: { validFrom: string | null; validTo: string | null }
): boolean {
  const startA = a.validFrom ?? "0000-01-01";
  const endA = a.validTo ?? "9999-12-31";
  const startB = b.validFrom ?? "0000-01-01";
  const endB = b.validTo ?? "9999-12-31";
  return startA <= endB && startB <= endA;
}

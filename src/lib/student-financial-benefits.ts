/**
 * Student Financial Benefits (Bourses, Réductions, Exonérations) — pure validation and business logic.
 * Implements issue #314: institutional system of individual financial benefits.
 * Testable without database.
 */

import { isIsoDate } from "./dashboard.ts";

export type BenefitType = 'bourse' | 'reduction' | 'exoneration_totale' | 'exoneration_partielle';
export type BenefitStatus = 'active' | 'revoked' | 'expired';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_GNF_AMOUNT = 2_147_483_647;

/** Status transitions allowed for benefits. */
export const BENEFIT_STATUS_TRANSITIONS: Record<BenefitStatus, BenefitStatus[]> = {
  active: ['revoked', 'expired'],
  revoked: [],
  expired: [],
};

/** Check if a status transition is valid. */
export function canTransitionBenefitStatus(
  currentStatus: BenefitStatus,
  newStatus: BenefitStatus
): boolean {
  return BENEFIT_STATUS_TRANSITIONS[currentStatus]?.includes(newStatus) ?? false;
}

/** Validate a benefit creation payload. */
export function validateBenefitCreate(input: {
  student_id?: unknown;
  administrative_enrollment_id?: unknown;
  fee_grid_id?: unknown;
  obligation_id?: unknown;
  benefit_type?: unknown;
  fixed_amount_gnf?: unknown;
  percentage?: unknown;
  funder?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
  justification?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.student_id !== "string" || !UUID.test(input.student_id)) {
    return { ok: false, error: "etudiant_invalide" };
  }
  if (input.administrative_enrollment_id !== undefined && input.administrative_enrollment_id !== null) {
    if (typeof input.administrative_enrollment_id !== "string" || !UUID.test(input.administrative_enrollment_id)) {
      return { ok: false, error: "inscription_invalide" };
    }
  }
  if (input.fee_grid_id !== undefined && input.fee_grid_id !== null) {
    if (typeof input.fee_grid_id !== "string" || !UUID.test(input.fee_grid_id)) {
      return { ok: false, error: "grille_tarifaire_invalide" };
    }
  }
  if (input.obligation_id !== undefined && input.obligation_id !== null) {
    if (typeof input.obligation_id !== "string" || !UUID.test(input.obligation_id)) {
      return { ok: false, error: "obligation_invalide" };
    }
  }
  if (typeof input.benefit_type !== "string" ||
      !['bourse', 'reduction', 'exoneration_totale', 'exoneration_partielle'].includes(input.benefit_type)) {
    return { ok: false, error: "type_avantage_invalide" };
  }

  // Validate amount specification per benefit type
  const benefitType = input.benefit_type as BenefitType;
  const fixedAmount = input.fixed_amount_gnf;
  const percentage = input.percentage;
  const hasFixed = typeof fixedAmount === "number" && Number.isSafeInteger(fixedAmount) && fixedAmount > 0;
  const hasPercentage = typeof percentage === "number" && percentage > 0 && percentage <= 100;

  if (benefitType === 'bourse' || benefitType === 'reduction') {
    if (!hasFixed && !hasPercentage) {
      return { ok: false, error: "montant_ou_pourcentage_requis" };
    }
    if (hasFixed && hasPercentage) {
      return { ok: false, error: "un_seul_type_montant" };
    }
    if (hasFixed && (fixedAmount > MAX_GNF_AMOUNT || fixedAmount <= 0)) {
      return { ok: false, error: "montant_fixe_invalide" };
    }
    if (hasPercentage && (percentage >= 100 || percentage <= 0)) {
      return { ok: false, error: "pourcentage_invalide" };
    }
  } else if (benefitType === 'exoneration_totale') {
    if (fixedAmount !== undefined && fixedAmount !== null) {
      return { ok: false, error: "exoneration_totale_sans_montant" };
    }
    if (percentage !== undefined && percentage !== null) {
      return { ok: false, error: "exoneration_totale_sans_pourcentage" };
    }
  } else if (benefitType === 'exoneration_partielle') {
    if (fixedAmount !== undefined && fixedAmount !== null) {
      return { ok: false, error: "exoneration_partielle_sans_montant_fixe" };
    }
    if (!hasPercentage) {
      return { ok: false, error: "pourcentage_requis_exoneration_partielle" };
    }
    if (percentage >= 100) {
      return { ok: false, error: "pourcentage_max_99_exoneration_partielle" };
    }
  }

  if (input.funder !== undefined && input.funder !== null) {
    if (typeof input.funder !== "string" || input.funder.trim().length < 2 || input.funder.trim().length > 200) {
      return { ok: false, error: "financeur_invalide" };
    }
  }

  if (input.valid_from !== undefined) {
    if (typeof input.valid_from !== "string" || !isIsoDate(input.valid_from)) {
      return { ok: false, error: "date_debut_invalide" };
    }
  }

  if (input.valid_to !== undefined && input.valid_to !== null) {
    if (typeof input.valid_to !== "string" || !isIsoDate(input.valid_to)) {
      return { ok: false, error: "date_fin_invalide" };
    }
    if (input.valid_from && input.valid_to && input.valid_to < input.valid_from) {
      return { ok: false, error: "periode_invalide" };
    }
  }

  if (typeof input.justification !== "string" ||
      input.justification.trim().length < 10 ||
      input.justification.trim().length > 2000) {
    return { ok: false, error: "justification_invalide" };
  }

  return { ok: true };
}

/** Validate a benefit update payload (modification of parameters). */
export function validateBenefitUpdate(input: {
  benefit_type?: unknown;
  fixed_amount_gnf?: unknown;
  percentage?: unknown;
  funder?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
  justification?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }

  if (input.benefit_type !== undefined) {
    if (typeof input.benefit_type !== "string" ||
        !['bourse', 'reduction', 'exoneration_totale', 'exoneration_partielle'].includes(input.benefit_type)) {
      return { ok: false, error: "type_avantage_invalide" };
    }
  }

  // Note: Changing benefit_type after creation is allowed but must be validated
  // against other fields if provided. Full validation would need current state.
  // This is a partial validation for individual field updates.

  if (input.fixed_amount_gnf !== undefined && input.fixed_amount_gnf !== null) {
    if (typeof input.fixed_amount_gnf !== "number" ||
        !Number.isSafeInteger(input.fixed_amount_gnf) ||
        input.fixed_amount_gnf <= 0 ||
        input.fixed_amount_gnf > MAX_GNF_AMOUNT) {
      return { ok: false, error: "montant_fixe_invalide" };
    }
  }

  if (input.percentage !== undefined && input.percentage !== null) {
    if (typeof input.percentage !== "number" ||
        input.percentage <= 0 ||
        input.percentage > 100) {
      return { ok: false, error: "pourcentage_invalide" };
    }
  }

  if (input.funder !== undefined && input.funder !== null) {
    if (typeof input.funder !== "string" || input.funder.trim().length < 2 || input.funder.trim().length > 200) {
      return { ok: false, error: "financeur_invalide" };
    }
  }

  if (input.valid_from !== undefined && input.valid_from !== null) {
    if (typeof input.valid_from !== "string" || !isIsoDate(input.valid_from)) {
      return { ok: false, error: "date_debut_invalide" };
    }
  }

  if (input.valid_to !== undefined && input.valid_to !== null && input.valid_to !== "") {
    if (typeof input.valid_to !== "string" || !isIsoDate(input.valid_to)) {
      return { ok: false, error: "date_fin_invalide" };
    }
    if (input.valid_from && input.valid_to && input.valid_to < input.valid_from) {
      return { ok: false, error: "periode_invalide" };
    }
  }

  if (input.justification !== undefined) {
    if (typeof input.justification !== "string" ||
        input.justification.trim().length < 3 ||
        input.justification.trim().length > 2000) {
      return { ok: false, error: "justification_invalide" };
    }
  }

  return { ok: true };
}

/** Validate a benefit revocation payload. */
export function validateBenefitRevocation(input: {
  reason?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.reason !== "string" || input.reason.trim().length < 3 || input.reason.trim().length > 1000) {
    return { ok: false, error: "motif_revocation_invalide" };
  }
  return { ok: true };
}

/** Validate a benefit application payload (by accountant). */
export function validateBenefitApplication(input: {
  benefit_id?: unknown;
  obligation_id?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.benefit_id !== "string" || !UUID.test(input.benefit_id)) {
    return { ok: false, error: "avantage_invalide" };
  }
  if (typeof input.obligation_id !== "string" || !UUID.test(input.obligation_id)) {
    return { ok: false, error: "obligation_invalide" };
  }
  return { ok: true };
}

/** Validate a benefit application cancellation payload. */
export function validateBenefitApplicationCancellation(input: {
  reason?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.reason !== "string" || input.reason.trim().length < 3 || input.reason.trim().length > 1000) {
    return { ok: false, error: "motif_annulation_invalide" };
  }
  return { ok: true };
}

/**
 * Calculate the benefit amount for a given obligation balance.
 * Returns the amount to apply (capped at obligation balance).
 */
export function calculateBenefitAmount(
  benefitType: BenefitType,
  fixedAmountGnf: number | null,
  percentage: number | null,
  obligationBalanceGnf: number
): number {
  if (obligationBalanceGnf <= 0) return 0;

  let appliedAmount = 0;

  switch (benefitType) {
    case 'exoneration_totale':
      appliedAmount = obligationBalanceGnf; // Bring to zero
      break;
    case 'exoneration_partielle':
      if (percentage !== null && percentage > 0) {
        appliedAmount = Math.floor(obligationBalanceGnf * percentage / 100);
      }
      break;
    case 'bourse':
    case 'reduction':
      if (fixedAmountGnf !== null && fixedAmountGnf > 0) {
        appliedAmount = fixedAmountGnf;
      } else if (percentage !== null && percentage > 0) {
        appliedAmount = Math.floor(obligationBalanceGnf * percentage / 100);
      }
      break;
  }

  // Cap at obligation balance (never exceed, never negative)
  return Math.min(Math.max(appliedAmount, 0), obligationBalanceGnf);
}

/**
 * Compute the total applied benefits for an obligation (for overlap checking).
 * Returns sum of non-cancelled, active benefit applications.
 */
export interface BenefitApplicationSummary {
  benefit_id: string;
  obligation_id: string;
  applied_amount_gnf: number;
  benefit_type: BenefitType;
  benefit_status: BenefitStatus;
}

export function computeTotalAppliedBenefits(
  applications: BenefitApplicationSummary[],
  obligationAmountGnf: number
): { total_applied: number; exceeds_limit: boolean } {
  let total = 0;
  for (const app of applications) {
    if (app.benefit_status === 'active') {
      total += app.applied_amount_gnf;
    }
  }
  return {
    total_applied: total,
    exceeds_limit: total > obligationAmountGnf
  };
}

/**
 * Determine if a benefit is currently valid (active and within date range).
 */
export function isBenefitCurrentlyValid(
  benefit: {
    status: BenefitStatus;
    valid_from: string;
    valid_to: string | null;
  }
): boolean {
  if (benefit.status !== 'active') return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const validFrom = new Date(benefit.valid_from);
  validFrom.setHours(0, 0, 0, 0);
  if (validFrom > today) return false;
  if (benefit.valid_to) {
    const validTo = new Date(benefit.valid_to);
    validTo.setHours(0, 0, 0, 0);
    if (validTo < today) return false;
  }
  return true;
}

/**
 * Format benefit type for display.
 */
export const BENEFIT_TYPE_LABELS: Record<BenefitType, string> = {
  bourse: "Bourse",
  reduction: "Réduction",
  exoneration_totale: "Exonération totale",
  exoneration_partielle: "Exonération partielle",
};

/**
 * Format benefit status for display.
 */
export const BENEFIT_STATUS_LABELS: Record<BenefitStatus, string> = {
  active: "Actif",
  revoked: "Révoqué",
  expired: "Expiré",
};

/**
 * Get all benefit types with their definitions.
 */
export const BENEFIT_TYPE_DEFINITIONS: Array<{
  type: BenefitType;
  label: string;
  description: string;
  requires_amount: boolean;
  requires_percentage: boolean;
  max_percentage: number | null;
}> = [
  {
    type: 'bourse',
    label: "Bourse",
    description: "Montant fixe ou pourcentage accordé par un financeur (ex: État, fondation)",
    requires_amount: true,
    requires_percentage: false,
    max_percentage: 99,
  },
  {
    type: 'reduction',
    label: "Réduction",
    description: "Réduction du montant dû (montant fixe ou pourcentage)",
    requires_amount: true,
    requires_percentage: false,
    max_percentage: 99,
  },
  {
    type: 'exoneration_totale',
    label: "Exonération totale",
    description: "L'obligation est ramenée à zéro (reste à payer = 0)",
    requires_amount: false,
    requires_percentage: false,
    max_percentage: null,
  },
  {
    type: 'exoneration_partielle',
    label: "Exonération partielle",
    description: "Un pourcentage de l'obligation est exonéré (1-99%)",
    requires_amount: false,
    requires_percentage: true,
    max_percentage: 99,
  },
];
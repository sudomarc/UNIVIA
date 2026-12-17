/**
 * Validation comptable explicite des paiements étudiants (#302).
 *
 * Logique pure, testable sans base. La base applique les mêmes règles
 * (migration 20261227000000_payment_validation.sql : contrainte d'état,
 * trigger de transition, registre de reçus) ; ce module est la source de
 * vérité côté application pour les routes et les agrégats.
 *
 * Décision produit : tout paiement reste `pending` jusqu'à validation
 * manuelle par la comptabilité. Les lignes historiques sont `legacy` :
 * elles comptent dans les encaissés (pas de requalification arbitraire)
 * mais ne donnent pas droit à un reçu avant revue explicite.
 */

export type PaymentValidationStatus =
  | "pending"
  | "validated"
  | "rejected"
  | "legacy";

export type PaymentValidationAction = "validate" | "reject";

export const PAYMENT_VALIDATION_STATUSES: readonly PaymentValidationStatus[] =
  ["pending", "validated", "rejected", "legacy"];

export function isPaymentValidationStatus(
  value: unknown
): value is PaymentValidationStatus {
  return (
    typeof value === "string" &&
    (PAYMENT_VALIDATION_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Un paiement ne compte dans les montants encaissés, soldes et exports que
 * s'il est validé, ou historique (`legacy`, antérieur au workflow).
 * `pending` et `rejected` sont toujours exclus. Une ligne sans statut
 * (ancienne fixture/lecture partielle) est traitée comme historique.
 */
export function countsAsCollected(
  status: PaymentValidationStatus | null | undefined
): boolean {
  return status === undefined || status === null || status === "validated" || status === "legacy";
}

/** Seul un paiement validé peut donner lieu à un reçu PDF. */
export function isReceiptEligible(
  status: PaymentValidationStatus | null | undefined
): boolean {
  return status === "validated";
}

/**
 * Transitions autorisées : pending/legacy -> validated/rejected.
 * `validated` et `rejected` sont terminaux (pas de double validation,
 * pas de réouverture silencieuse ; une correction passe par un nouvel
 * enregistrement audité).
 */
export function canDecidePayment(
  status: PaymentValidationStatus | null | undefined
): boolean {
  return status === "pending" || status === "legacy";
}

export type PaymentDecisionInput = {
  action?: unknown;
  reason?: unknown;
};

export type PaymentDecision =
  | { ok: true; action: PaymentValidationAction; reason: string | null }
  | { ok: false; error: string };

/** Valide le corps d'une décision comptable (rejet = motif obligatoire). */
export function parsePaymentDecision(input: PaymentDecisionInput): PaymentDecision {
  if (input.action !== "validate" && input.action !== "reject") {
    return { ok: false, error: "action_invalide" };
  }
  if (input.action === "validate") {
    if (input.reason !== undefined && input.reason !== null && input.reason !== "") {
      return { ok: false, error: "motif_interdit_validation" };
    }
    return { ok: true, action: "validate", reason: null };
  }
  if (typeof input.reason !== "string") {
    return { ok: false, error: "motif_rejet_requis" };
  }
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "motif_rejet_invalide" };
  }
  return { ok: true, action: "reject", reason };
}

export function statusAfterDecision(
  action: PaymentValidationAction
): PaymentValidationStatus {
  return action === "validate" ? "validated" : "rejected";
}

/** Somme encaissée : exclut pending/rejected, inclut validated/legacy. */
export function sumCollectedPayments(
  payments: readonly {
    montant_gnf: number;
    validation_status?: PaymentValidationStatus | null;
  }[]
): number {
  return payments
    .filter((payment) => countsAsCollected(payment.validation_status))
    .reduce((sum, payment) => sum + payment.montant_gnf, 0);
}

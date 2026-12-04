/**
 * Accounting payment visibility rule (#302).
 *
 * A payment is money received only once accounting has validated it. Rows
 * recorded before the status column existed keep `status IS NULL` and are
 * historical money: they must be counted. A `pending` payment is a declaration,
 * a `rejected` payment was refused — neither is collected.
 *
 * Use this filter on every aggregate, balance and export that answers
 * "how much was collected". Using the raw table silently counts money the
 * institution never accepted.
 */
export const COLLECTED_PAYMENTS_FILTER = "status.is.null,status.eq.validated";

/** Rows a caller must be able to see to render a payment in a list. */
export type PaymentStatusRow = {
  id: string;
  montant_gnf: number | string | null;
  status?: string | null;
};

/** Amount that is genuinely collected, from rows already read. */
export function collectedAmountOf(payments: readonly PaymentStatusRow[]): number {
  return payments.reduce((total, payment) => {
    const status = payment.status ?? null;
    const collected = status === null || status === "validated";
    return collected ? total + Number(payment.montant_gnf ?? 0) : total;
  }, 0);
}

/**
 * A payment that accounting has not accepted: a declaration awaiting review,
 * or a refusal. Neither is money in the institution's hands (#302).
 */
export function isPendingOrRejectedPayment(status: string | null | undefined): boolean {
  return status === "pending" || status === "rejected";
}

/**
 * Status a student fee row may show. A pending payment is not a settlement;
 * showing it as "réglé" would tell a family their fees are paid while
 * accounting has not accepted the money.
 */
export function paymentSettlementStatus(status: string | null | undefined): "regle" | "en_attente" | "refuse" | "inconnu" {
  if (status === null || status === undefined) return "inconnu";
  if (status === "validated") return "regle";
  if (status === "pending") return "en_attente";
  if (status === "rejected") return "refuse";
  return "inconnu";
}
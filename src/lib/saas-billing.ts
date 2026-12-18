/**
 * Facturation SaaS UNIVIA : factures d'abonnement, avoirs, rapprochement (#212).
 *
 * Strictement séparée des frais étudiants payés à l'établissement :
 * une facture SaaS est liée au tenant et à son abonnement exact,
 * émise par la plateforme. Suivi manuel des règlements tant qu'aucun
 * prestataire de paiement n'est validé ; numéros/taxes/mentions
 * officiels seulement après validation par un référent compétent.
 */

export type SaasInvoiceStatus =
  | "draft"
  | "sent"
  | "paid"
  | "overdue"
  | "cancelled"
  | "refunded";

export const SAAS_INVOICE_TRANSITIONS: Readonly<
  Record<SaasInvoiceStatus, readonly SaasInvoiceStatus[]>
> = {
  draft: ["sent", "cancelled"],
  sent: ["paid", "overdue", "cancelled"],
  overdue: ["paid", "cancelled"],
  paid: ["refunded"],
  cancelled: [],
  refunded: [],
};

export type SaasLineItem = {
  description: string;
  quantity: number;
  unit_price_gnf: number;
};

/** Total exact des lignes ; toute incohérence est refusée, pas arrondie. */
export function saasInvoiceTotal(
  lines: readonly SaasLineItem[],
  taxRateBps: number | null
): { subtotal_gnf: number; tax_gnf: number; total_gnf: number } | null {
  if (lines.length === 0) return null;
  let subtotal = 0;
  for (const line of lines) {
    if (
      !line.description.trim() ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity <= 0 ||
      !Number.isSafeInteger(line.unit_price_gnf) ||
      line.unit_price_gnf < 0
    ) {
      return null;
    }
    subtotal += line.quantity * line.unit_price_gnf;
  }
  if (taxRateBps !== null && (taxRateBps < 0 || taxRateBps > 10000)) return null;
  const tax = taxRateBps === null ? 0 : Math.round((subtotal * taxRateBps) / 10000);
  return { subtotal_gnf: subtotal, tax_gnf: tax, total_gnf: subtotal + tax };
}

/**
 * Émission officielle seulement après validation fiscale des numéros,
 * totaux, taxes et mentions ; avant cela, brouillon interne.
 */
export function canIssueSaasInvoice(input: {
  status: SaasInvoiceStatus;
  fiscalValidated: boolean;
  actorRole: string;
}): boolean {
  return (
    input.status === "draft" &&
    input.fiscalValidated &&
    (input.actorRole === "dev" || input.actorRole === "platform")
  );
}

export type Reconciliation = {
  state: "unpaid" | "partial" | "settled" | "overpaid";
  remaining_gnf: number;
};

/** Rapprochement manuel : règlements plateforme vs montant facturé. */
export function reconcileSaasInvoice(
  amountGnf: number,
  payments: readonly { amount_gnf: number; reference: string }[]
): Reconciliation | null {
  const references = new Set<string>();
  let paid = 0;
  for (const payment of payments) {
    if (
      !Number.isSafeInteger(payment.amount_gnf) ||
      payment.amount_gnf <= 0 ||
      !payment.reference.trim() ||
      references.has(payment.reference)
    ) {
      return null;
    }
    references.add(payment.reference);
    paid += payment.amount_gnf;
  }
  const remaining = amountGnf - paid;
  return {
    state:
      paid === 0
        ? "unpaid"
        : remaining > 0
          ? "partial"
          : remaining === 0
            ? "settled"
            : "overpaid",
    remaining_gnf: remaining,
  };
}

/** Paiement en ligne désactivé tant que prestataire/exigences non validés. */
export function onlineSaasPaymentEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.UNIVIA_SAAS_ONLINE_PAYMENT_ENABLED === "true";
}

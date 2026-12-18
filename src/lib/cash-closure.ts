/**
 * Comptabilité qui encaisse (#536) : clôture de journée.
 * Seuls les paiements validés comptent dans l'encaissé ; l'écart
 * entre espèces comptées et espèces attendues est explicite, jamais
 * masqué. Aucune clôture ne modifie un paiement.
 */
import { countsAsCollected, type PaymentValidationStatus } from "./payment-validation.ts";

export type ClosurePayment = {
  montant_gnf: number;
  method?: string | null;
  validation_status?: PaymentValidationStatus | null;
  recu_le?: string | null;
};

export type CashClosureSummary = {
  collectedGnf: number;
  cashExpectedGnf: number;
  paymentsCount: number;
  byMethod: Record<string, number>;
};

export function summarizeCashClosure(payments: readonly ClosurePayment[]): CashClosureSummary {
  const collected = payments.filter((p) => countsAsCollected(p.validation_status));
  const byMethod: Record<string, number> = {};
  for (const payment of collected) {
    const method = payment.method?.trim() || "non_precise";
    byMethod[method] = (byMethod[method] ?? 0) + Number(payment.montant_gnf ?? 0);
  }
  return {
    collectedGnf: collected.reduce((sum, p) => sum + Number(p.montant_gnf ?? 0), 0),
    cashExpectedGnf: byMethod["cash"] ?? byMethod["especes"] ?? 0,
    paymentsCount: collected.length,
    byMethod,
  };
}

export function checkCashClosureInput(body: Record<string, unknown>):
  | { ok: true; countedCashGnf: number; note: string | null }
  | { ok: false; error: string } {
  const counted = body.counted_cash_gnf;
  if (typeof counted !== "number" || !Number.isFinite(counted) || counted < 0 || counted > 1_000_000_000) {
    return { ok: false, error: "especes_comptees_invalides" };
  }
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;
  if (note && note.length > 500) return { ok: false, error: "note_trop_longue" };
  return { ok: true, countedCashGnf: Math.round(counted), note };
}

export function closureDiscrepancy(summary: CashClosureSummary, countedCashGnf: number): number {
  return countedCashGnf - summary.cashExpectedGnf;
}

/**
 * Crédit étudiant et affectation automatique (#303).
 *
 * Logique pure, testable sans base. La base applique les mêmes règles de
 * façon atomique (migration 20261227000001_student_credit_ledger.sql :
 * ledger immuable, RPC d'affectation avec verrou par étudiant).
 *
 * Décisions produit : trop-perçu conservé en crédit (pas de remboursement
 * espèces standard), utilisation automatique sur les prochaines sommes
 * exigibles, frais obligatoires avant facultatifs, reliquat exact si le
 * crédit ne couvre pas l'échéance, détail visible comptabilité seule.
 */

export type CreditLedgerEntryType =
  | "credit_created"
  | "credit_applied"
  | "credit_cancelled"
  | "correction";

export type CreditLedgerEntry = {
  entry_type: CreditLedgerEntryType;
  amount_gnf: number; // toujours positif ; le sens vient du type
};

/** Solde dérivé du ledger (jamais un solde modifiable sans écritures). */
export function creditBalance(entries: readonly CreditLedgerEntry[]): number {
  let balance = 0;
  for (const entry of entries) {
    if (entry.entry_type === "credit_created" || entry.entry_type === "correction") {
      balance += entry.amount_gnf;
    } else {
      balance -= entry.amount_gnf;
    }
  }
  return balance;
}

export type CreditObligation = {
  fee_id: string;
  /** Reste dû avant crédit (montant du frais - paiements validés - avantages). */
  due_gnf: number;
  /** true = frais obligatoire, prioritaire sur les facultatifs. */
  mandatory: boolean;
  /** Échéance ISO optionnelle, départage à priorité égale. */
  due_date?: string | null;
};

export type CreditAllocation = {
  fee_id: string;
  applied_gnf: number;
  remaining_due_gnf: number;
};

export type CreditAllocationResult = {
  allocations: CreditAllocation[];
  total_applied_gnf: number;
  remaining_credit_gnf: number;
};

/**
 * Affecte le crédit disponible aux obligations : obligatoires d'abord,
 * puis échéance la plus proche. Chaque franc de crédit est consommé au
 * plus une fois ; un crédit insuffisant laisse un reliquat exact.
 */
export function allocateStudentCredit(
  availableCreditGnf: number,
  obligations: readonly CreditObligation[]
): CreditAllocationResult {
  const ordered = [...obligations]
    .filter((obligation) => obligation.due_gnf > 0)
    .sort((a, b) => {
      if (a.mandatory !== b.mandatory) return a.mandatory ? -1 : 1;
      const dateA = a.due_date ?? "9999-12-31";
      const dateB = b.due_date ?? "9999-12-31";
      if (dateA !== dateB) return dateA < dateB ? -1 : 1;
      return a.fee_id.localeCompare(b.fee_id);
    });

  let remainingCredit = Math.max(0, Math.floor(availableCreditGnf));
  const allocations: CreditAllocation[] = [];
  for (const obligation of ordered) {
    const applied = Math.min(remainingCredit, obligation.due_gnf);
    if (applied > 0) {
      allocations.push({
        fee_id: obligation.fee_id,
        applied_gnf: applied,
        remaining_due_gnf: obligation.due_gnf - applied,
      });
      remainingCredit -= applied;
    }
  }

  return {
    allocations,
    total_applied_gnf: allocations.reduce((sum, a) => sum + a.applied_gnf, 0),
    remaining_credit_gnf: remainingCredit,
  };
}

/**
 * Trop-perçu détectable uniquement à partir de paiements validés (ou
 * historiques) : excédent des encaissés sur le montant du frais, diminué
 * des crédits déjà créés pour ce frais afin de ne jamais créditer deux fois.
 */
export function detectOverpayment(input: {
  feeAmountGnf: number;
  collectedGnf: number;
  alreadyCreditedGnf: number;
}): number {
  return Math.max(
    0,
    input.collectedGnf - input.feeAmountGnf - Math.max(0, input.alreadyCreditedGnf)
  );
}

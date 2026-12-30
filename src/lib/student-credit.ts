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
 *
 * Décision Patrick du 2026-12-30 (#303) : le crédit étudiant expire à la
 * fin de l'année scolaire où il a été créé. Chaque lot (création ou
 * correction positive) porte `expires_on` = date de fin officielle de
 * l'année scolaire en cours ; il reste utilisable ce jour-là inclus et
 * le reliquat non consommé est soldé par une écriture `credit_expired`
 * idempotente. Les lots historiques sans `expires_on` n'expirent pas
 * rétroactivement : aucune date n'est inventée pour eux.
 */

export const STUDENT_CREDIT_EXPIRY_RULE = {
  decided_by: "Patrick",
  decided_on: "2026-12-30",
  rule: "fin_annee_scolaire",
} as const;

export type CreditLedgerEntryType =
  | "credit_created"
  | "credit_applied"
  | "credit_cancelled"
  | "credit_expired"
  | "correction";

export type CreditLedgerEntry = {
  entry_type: CreditLedgerEntryType;
  amount_gnf: number; // toujours positif ; le sens vient du type
  /** Identifiant d'écriture, requis pour planifier une expiration par lot. */
  id?: string;
  /** Dernier jour d'utilisation du lot (fin d'année scolaire), ISO date. */
  expires_on?: string | null;
  created_at?: string;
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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Date d'expiration d'un lot créé pendant une année scolaire : la fin
 * officielle de l'année (`academic_years.end_date`). Retourne null si
 * l'année n'est pas configurée ou invalide — on n'invente pas de date.
 */
export function creditExpiryDateForAcademicYear(
  academicYear: { end_date?: string | null } | null | undefined
): string | null {
  const end = academicYear?.end_date;
  if (!end || !ISO_DATE.test(end)) return null;
  const parsed = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== end) {
    return null;
  }
  return end;
}

export type CreditLot = {
  entry_id: string | null;
  amount_gnf: number;
  remaining_gnf: number;
  expires_on: string | null;
};

/**
 * Lots de crédit et reliquat par lot. La consommation (affectations,
 * annulations, expirations déjà écrites) est imputée en FIFO sur les
 * lots qui expirent le plus tôt, les lots sans date d'expiration en
 * dernier : c'est le même ordre que la fonction SQL d'expiration.
 */
export function creditLots(entries: readonly CreditLedgerEntry[]): CreditLot[] {
  const lots = entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        entry.entry_type === "credit_created" || entry.entry_type === "correction"
    )
    .sort((a, b) => {
      const dateA = a.entry.expires_on ?? "9999-12-31";
      const dateB = b.entry.expires_on ?? "9999-12-31";
      if (dateA !== dateB) return dateA < dateB ? -1 : 1;
      const createdA = a.entry.created_at ?? "";
      const createdB = b.entry.created_at ?? "";
      if (createdA !== createdB) return createdA < createdB ? -1 : 1;
      return a.index - b.index;
    });
  let consumption = entries.reduce(
    (sum, entry) =>
      entry.entry_type === "credit_applied" ||
      entry.entry_type === "credit_cancelled" ||
      entry.entry_type === "credit_expired"
        ? sum + entry.amount_gnf
        : sum,
    0
  );
  return lots.map(({ entry }) => {
    const consumed = Math.min(entry.amount_gnf, Math.max(0, consumption));
    consumption -= consumed;
    return {
      entry_id: entry.id ?? null,
      amount_gnf: entry.amount_gnf,
      remaining_gnf: entry.amount_gnf - consumed,
      expires_on: entry.expires_on ?? null,
    };
  });
}

/**
 * Solde réellement utilisable à une date donnée : les reliquats de lots
 * dont l'année scolaire est terminée (strictement avant `onDate`) sont
 * exclus, même si l'écriture `credit_expired` n'a pas encore été passée.
 * Le lot reste utilisable le jour `expires_on` inclus.
 */
export function availableCreditBalance(
  entries: readonly CreditLedgerEntry[],
  onDate: string
): number {
  if (!ISO_DATE.test(onDate)) throw new Error("date_invalide");
  return creditLots(entries).reduce(
    (sum, lot) =>
      lot.expires_on === null || lot.expires_on >= onDate
        ? sum + lot.remaining_gnf
        : sum,
    0
  );
}

export type CreditExpiryWrite = {
  /** Écriture du lot expiré ; clé d'idempotence SQL `expire:<id>`. */
  lot_entry_id: string;
  amount_gnf: number;
  expires_on: string;
};

/**
 * Écritures `credit_expired` à passer pour solder les lots expirés à
 * `onDate`. Idempotent par construction : une fois l'écriture passée,
 * le reliquat du lot tombe à zéro et le plan suivant est vide.
 */
export function planCreditExpiry(
  entries: readonly CreditLedgerEntry[],
  onDate: string
): CreditExpiryWrite[] {
  if (!ISO_DATE.test(onDate)) throw new Error("date_invalide");
  return creditLots(entries)
    .filter(
      (lot) =>
        lot.entry_id !== null &&
        lot.expires_on !== null &&
        lot.expires_on < onDate &&
        lot.remaining_gnf > 0
    )
    .map((lot) => ({
      lot_entry_id: lot.entry_id as string,
      amount_gnf: lot.remaining_gnf,
      expires_on: lot.expires_on as string,
    }));
}

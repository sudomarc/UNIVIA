/**
 * Espace Comptabilité : files d'opérations et périmètre explicite (#202).
 *
 * Distinct de l'espace Direction : seul le rôle comptable y travaille,
 * sur son seul tenant (résolu côté serveur). Les montants affichés
 * suivent la validation comptable (#302) : seuls les paiements validés
 * ou historiques comptent comme encaissés, les reçus exigent une
 * validation. Ce qui n'est pas dans le périmètre est signalé comme tel
 * plutôt que simulé.
 */

export type AccountingCounts = {
  payments_pending: number | null;
  payments_rejected: number | null;
  payments_legacy: number | null;
};

export type AccountingQueue = {
  key: string;
  label: string;
  count: number | null;
  action: "validation" | "revue" | "suivi";
};

export function buildAccountingQueues(counts: AccountingCounts): AccountingQueue[] {
  return [
    {
      key: "paiements_en_attente",
      label: "Paiements en attente de validation",
      count: counts.payments_pending,
      action: "validation",
    },
    {
      key: "paiements_historiques",
      label: "Paiements historiques à revoir avant reçu",
      count: counts.payments_legacy,
      action: "revue",
    },
    {
      key: "paiements_rejetes",
      label: "Paiements rejetés (motif tracé)",
      count: counts.payments_rejected,
      action: "suivi",
    },
  ];
}

/** Séparation des tâches : saisie/validation comptable, jamais Direction ici. */
export function accountingActionsForRole(role: string): readonly string[] {
  switch (role) {
    case "accountant":
      return ["saisie", "validation", "revue", "export"];
    default:
      return [];
  }
}

export function canAccessAccountingWorkspace(role: string): boolean {
  return accountingActionsForRole(role).length > 0;
}

/**
 * Écran de traitement de la validation comptable (#302/#202) : logique
 * pure de regroupement et de libellés, testable sans base ni DOM.
 * L'action elle-même passe par l'API existante
 * `PATCH /api/schools/[slug]/accounting/payments/[id]/validation`,
 * seule la comptabilité (`finance_write`) peut décider, côté serveur.
 */

export type PaymentQueueStatus = "pending" | "legacy" | "rejected";

export type PaymentQueueItem = {
  id: string;
  studentName: string;
  feeLabel: string;
  amountGnf: number;
  receivedOn: string;
  status: PaymentQueueStatus;
  rejectionReason: string | null;
};

export type PaymentQueues = Record<PaymentQueueStatus, PaymentQueueItem[]>;

/** Regroupe les paiements par file, plus récents d'abord, sans muter l'entrée. */
export function groupPaymentsByQueue(
  items: readonly PaymentQueueItem[]
): PaymentQueues {
  const queues: PaymentQueues = { pending: [], legacy: [], rejected: [] };
  for (const item of items) queues[item.status].push(item);
  for (const status of Object.keys(queues) as PaymentQueueStatus[]) {
    queues[status].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
  }
  return queues;
}

export const PAYMENT_QUEUE_LABELS: Record<
  PaymentQueueStatus,
  { title: string; empty: string; decidable: boolean }
> = {
  pending: {
    title: "En attente de validation",
    empty: "Aucun paiement en attente de validation.",
    decidable: true,
  },
  legacy: {
    title: "Historiques à revoir avant reçu",
    empty: "Aucun paiement historique à revoir.",
    decidable: true,
  },
  rejected: {
    title: "Rejetés (motif tracé)",
    empty: "Aucun paiement rejeté.",
    decidable: false,
  },
};

/** Libellés français des codes d'erreur de l'API de validation (#302). */
export function paymentValidationErrorLabel(code: string): string {
  const labels: Record<string, string> = {
    permission_finance_requise:
      "Seule la comptabilité peut valider ou rejeter un paiement.",
    paiement_introuvable: "Ce paiement est introuvable dans cet établissement.",
    paiement_deja_decide:
      "Ce paiement a déjà été décidé. Recharge la page pour voir la file à jour.",
    motif_rejet_requis: "Le rejet exige un motif.",
    motif_rejet_invalide: "Le motif de rejet doit contenir entre 3 et 500 caractères.",
    motif_interdit_validation: "Une validation ne prend pas de motif.",
    action_invalide: "Action invalide.",
    identifiant_invalide: "Identifiant de paiement invalide.",
    corps_invalide: "Demande invalide.",
    decision_impossible: "La décision n'a pas pu être enregistrée. Réessaie.",
    erreur_base: "Erreur de base de données. Réessaie dans un instant.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie et réessaie.";
}

/**
 * Fonctionnalités explicitement hors périmètre de cet espace (#202) :
 * signalées à l'utilisateur, jamais présentées comme disponibles.
 */
export const ACCOUNTING_OUT_OF_SCOPE: readonly string[] = [
  "Paiement en ligne par prestataire (aucun prestataire validé)",
  "Facturation de l'abonnement UNIVIA (espace Abonnement, séparé des frais étudiants)",
  "Sanctions automatiques en cas d'impayé (décision humaine uniquement)",
];

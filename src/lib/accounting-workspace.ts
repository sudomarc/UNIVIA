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
 * Fonctionnalités explicitement hors périmètre de cet espace (#202) :
 * signalées à l'utilisateur, jamais présentées comme disponibles.
 */
export const ACCOUNTING_OUT_OF_SCOPE: readonly string[] = [
  "Paiement en ligne par prestataire (aucun prestataire validé)",
  "Facturation de l'abonnement UNIVIA (espace Abonnement, séparé des frais étudiants)",
  "Sanctions automatiques en cas d'impayé (décision humaine uniquement)",
];

/**
 * Espace Scolarité : files de tâches et séparation des actions (#201).
 *
 * Regroupe les opérations académiques en attente sans présenter comme
 * fonctionnel un écran non livré : chaque file renvoie à un parcours
 * serveur réel (inscriptions #171, notes #185, délibérations #187,
 * admissions #320). Saisie, validation et publication restent des
 * actions séparées, avec des rôles distincts.
 */

export type ScolariteCounts = {
  enrollments_draft: number;
  enrollments_pending: number;
  grades_submitted: number;
  results_calculated: number;
  results_validated: number;
  applications_submitted: number;
  applications_additional_docs: number;
};

export type ScolariteQueue = {
  key: string;
  label: string;
  count: number;
  action: "saisie" | "validation" | "publication" | "suivi";
  href_suffix: string;
};

export function buildScolariteQueues(counts: ScolariteCounts): ScolariteQueue[] {
  return [
    {
      key: "inscriptions_brouillon",
      label: "Inscriptions en brouillon",
      count: counts.enrollments_draft,
      action: "saisie",
      href_suffix: "/classes",
    },
    {
      key: "inscriptions_en_attente",
      label: "Inscriptions à valider",
      count: counts.enrollments_pending,
      action: "validation",
      href_suffix: "/classes",
    },
    {
      key: "notes_soumises",
      label: "Notes soumises à valider",
      count: counts.grades_submitted,
      action: "validation",
      href_suffix: "/classes",
    },
    {
      key: "resultats_calcules",
      label: "Résultats en attente de délibération",
      count: counts.results_calculated,
      action: "validation",
      href_suffix: "/reports",
    },
    {
      key: "resultats_valides",
      label: "Résultats validés à publier",
      count: counts.results_validated,
      action: "publication",
      href_suffix: "/reports",
    },
    {
      key: "candidatures_soumises",
      label: "Candidatures à traiter",
      count: counts.applications_submitted,
      action: "suivi",
      href_suffix: "/admissions",
    },
    {
      key: "candidatures_pieces",
      label: "Candidatures en attente de pièces",
      count: counts.applications_additional_docs,
      action: "suivi",
      href_suffix: "/admissions",
    },
  ];
}

export function totalPendingTasks(counts: ScolariteCounts): number {
  return buildScolariteQueues(counts).reduce((sum, queue) => sum + queue.count, 0);
}

/** Séparation saisie / validation / publication par rôle. */
export function scolariteActionsForRole(role: string): readonly string[] {
  switch (role) {
    case "registrar":
      return ["saisie", "validation", "suivi"];
    case "director":
    case "admin":
      return ["saisie", "validation", "publication", "suivi"];
    default:
      return [];
  }
}

export function canAccessScolariteWorkspace(role: string): boolean {
  return scolariteActionsForRole(role).length > 0;
}

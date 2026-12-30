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

/**
 * Écrans de traitement Scolarité (#201) : logique pure des actions
 * proposées par tâche et par rôle, alignée sur les gardes serveur
 * existantes (inscriptions #171, notes #185, délibérations #187).
 * L'écran ne décide de rien : chaque action passe par l'API tenant,
 * qui revérifie rôle, statut et historique côté serveur.
 */

export type ScolariteTaskKind = "enrollment" | "grade" | "result";

export type ScolariteTaskItem = {
  id: string;
  kind: ScolariteTaskKind;
  studentName: string;
  detail: string;
  status: string;
  /** Ancienneté/échéance réelle (#201), si la date de création est connue. */
  timing?: ScolariteTaskTiming;
};

export type ScolariteTaskAction = {
  key: string;
  label: string;
  /** Valeur envoyée à l'API (to_status inscription, action note/résultat). */
  apiValue: string;
};

const ACADEMIC_TREATMENT_ROLES: readonly string[] = ["registrar", "director", "admin"];
const PUBLICATION_ROLES: readonly string[] = ["director", "admin"];

/**
 * Actions proposées pour une tâche, séparation saisie / validation /
 * publication respectée : le registrar valide mais ne publie pas.
 */
export function scolariteTaskActions(
  item: Pick<ScolariteTaskItem, "kind" | "status">,
  role: string
): readonly ScolariteTaskAction[] {
  if (!ACADEMIC_TREATMENT_ROLES.includes(role)) return [];
  if (item.kind === "enrollment") {
    if (item.status === "draft") {
      return [{ key: "submit", label: "Soumettre à validation", apiValue: "pending" }];
    }
    if (item.status === "pending") {
      return [
        { key: "validate", label: "Valider l'inscription", apiValue: "validated" },
        { key: "return", label: "Renvoyer en brouillon", apiValue: "draft" },
      ];
    }
    return [];
  }
  if (item.kind === "grade") {
    return item.status === "submitted"
      ? [{ key: "validate", label: "Valider la note", apiValue: "validate" }]
      : [];
  }
  if (item.status === "calculated") {
    return [{ key: "validate", label: "Valider en délibération", apiValue: "validate" }];
  }
  if (item.status === "validated" && PUBLICATION_ROLES.includes(role)) {
    return [{ key: "publish", label: "Publier le résultat", apiValue: "publish" }];
  }
  return [];
}

export const SCOLARITE_TASK_LABELS: Record<
  ScolariteTaskKind,
  { title: string; empty: string }
> = {
  enrollment: {
    title: "Inscriptions à traiter",
    empty: "Aucune inscription en brouillon ou en attente.",
  },
  grade: {
    title: "Notes soumises à valider",
    empty: "Aucune note soumise en attente de validation.",
  },
  result: {
    title: "Résultats à délibérer / publier",
    empty: "Aucun résultat calculé ou validé en attente.",
  },
};

/** Libellés français des codes d'erreur des API de traitement académique. */
export function scolariteTreatmentErrorLabel(code: string): string {
  const labels: Record<string, string> = {
    permission_academique_requise:
      "Ton rôle ne permet pas cette action académique.",
    role_non_autorise:
      "Ton rôle ne permet pas cette action (publication réservée à la Direction).",
    fonctionnalite_non_deployee:
      "Fonctionnalité non déployée : la migration correspondante n'est pas encore appliquée sur cet environnement.",
    inscription_introuvable: "Inscription introuvable dans cet établissement.",
    inscription_deja_modifiee:
      "Cette inscription vient d'être modifiée. Recharge la page pour voir la file à jour.",
    transition_interdite: "Cette transition d'inscription n'est pas autorisée.",
    transition_sans_changement: "L'inscription est déjà dans cet état.",
    motif_requis: "Un motif écrit est requis pour cette décision.",
    note_introuvable: "Note introuvable dans cet établissement.",
    note_deja_traitee: "Cette note vient d'être traitée. Recharge la page.",
    note_non_soumise: "Cette note n'est plus en attente de validation.",
    resultat_introuvable: "Résultat introuvable dans cet établissement.",
    resultat_deja_traite: "Ce résultat vient d'être traité. Recharge la page.",
    resultat_non_calculable: "Ce résultat n'est plus en attente de délibération.",
    resultat_non_valide: "Seul un résultat validé en délibération peut être publié.",
    moyenne_absente: "Moyenne absente : délibération impossible en l'état.",
    historique_impossible:
      "L'historique de la décision n'a pas pu être écrit ; rien n'a été appliqué.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
    erreur_base: "Erreur de base de données. Réessaie dans un instant.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie et réessaie.";
}

/**
 * Échéances et ancienneté des files Scolarité (#201).
 *
 * Aucune échéance institutionnelle n'est inventée : seule une date
 * réelle portée par la tâche (ex. délai pièces complémentaires
 * d'admission) produit un état « en retard ». Sinon, on affiche
 * l'ancienneté en jours depuis la création, triée du plus ancien au
 * plus récent, pour prioriser sans sanction ni blocage.
 */
export type ScolariteTaskTiming = {
  /** Jours écoulés depuis la création (0 = aujourd'hui). */
  age_days: number;
  /** Échéance réelle si elle existe, sinon null. */
  due_date: string | null;
  /** Jours de retard sur l'échéance réelle, 0 si pas d'échéance/passée. */
  days_overdue: number;
  label: string;
};

function isoDay(value: string): string {
  return value.slice(0, 10);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = Date.parse(`${isoDay(fromIso)}T00:00:00.000Z`);
  const to = Date.parse(`${isoDay(toIso)}T00:00:00.000Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.round((to - from) / 86_400_000);
}

export function scolariteTaskTiming(input: {
  createdAt: string;
  dueDate?: string | null;
  todayIso: string;
}): ScolariteTaskTiming {
  const ageDays = Math.max(0, daysBetweenIso(input.createdAt, input.todayIso));
  const dueDate = input.dueDate ? isoDay(input.dueDate) : null;
  const daysOverdue = dueDate
    ? Math.max(0, daysBetweenIso(dueDate, input.todayIso))
    : 0;
  const ageLabel =
    ageDays === 0
      ? "aujourd'hui"
      : ageDays === 1
        ? "depuis hier"
        : `depuis ${ageDays} jours`;
  const label = dueDate
    ? daysOverdue > 0
      ? `Échéance ${dueDate} dépassée de ${daysOverdue} jour(s) · ${ageLabel}`
      : `Échéance ${dueDate} · ${ageLabel}`
    : `En attente ${ageLabel}`;
  return { age_days: ageDays, due_date: dueDate, days_overdue: daysOverdue, label };
}

/** Tri de file : échéances dépassées d'abord, puis plus ancien d'abord. */
export function sortScolariteTasksByUrgency<T extends { timing: ScolariteTaskTiming }>(
  items: readonly T[]
): T[] {
  return [...items].sort(
    (a, b) =>
      b.timing.days_overdue - a.timing.days_overdue ||
      b.timing.age_days - a.timing.age_days
  );
}

export type ScolariteQueueTiming = {
  /** Ancienneté de la tâche la plus ancienne de la file, ou null. */
  oldest_age_days: number | null;
  /** Tâches dont l'échéance réelle est dépassée. */
  overdue_count: number;
  label: string;
};

export function summarizeQueueTiming(
  timings: readonly ScolariteTaskTiming[]
): ScolariteQueueTiming {
  if (timings.length === 0) {
    return { oldest_age_days: null, overdue_count: 0, label: "Aucune tâche" };
  }
  const oldest = Math.max(...timings.map((timing) => timing.age_days));
  const overdue = timings.filter((timing) => timing.days_overdue > 0).length;
  const parts = [
    oldest === 0 ? "plus ancienne : aujourd'hui" : `plus ancienne : ${oldest} jour(s)`,
  ];
  if (overdue > 0) parts.push(`${overdue} échéance(s) dépassée(s)`);
  return { oldest_age_days: oldest, overdue_count: overdue, label: parts.join(" · ") };
}

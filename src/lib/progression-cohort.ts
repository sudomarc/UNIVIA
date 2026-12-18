/**
 * Écran cohorte de progression (#189) : logique pure.
 *
 * La proposition affichée est calculée par la même fonction pure que
 * le serveur (`proposeProgression`) à partir du résultat validé/publié
 * et de sa règle institutionnelle active. Sans règle validée, aucune
 * proposition automatique : seule une décision manuelle motivée est
 * proposée. L'API `student-progressions` revérifie tout côté serveur.
 */

import {
  checkProgressionDecision,
  proposeProgression,
  type ProgressionOutcome,
  type ProgressionProposal,
  type ProgressionRule,
} from "./progression.ts";

export const PROGRESSION_OUTCOME_LABELS: Record<ProgressionOutcome, string> = {
  admitted: "Admis — progression",
  repeating: "Redoublement",
  deferred: "Report / ajourné",
  graduated: "Diplômé",
  withdrawn: "Retrait",
};

export const PROGRESSION_REASON_LABELS: Record<string, string> = {
  aucun_resultat_source: "Aucun résultat source",
  resultat_non_valide: "Résultat non validé en délibération",
  regle_non_validee: "Aucune règle institutionnelle active rattachée au résultat",
  credits_insuffisants_pour_progresser:
    "Crédits insuffisants au regard du minimum de la règle",
  resultat_valide: "Résultat validé",
  credits_suffisants: "Crédits suffisants au regard de la règle",
  redoublement_autorise: "Redoublement autorisé par la règle",
  redoublement_non_autorise_par_la_regle:
    "Redoublement non autorisé par la règle active",
  nombre_max_redoublements_atteint: "Nombre maximal de redoublements atteint",
  decision_resultat_absente_ou_non_concluante:
    "Décision du résultat absente ou non concluante",
};

export type ProgressionCohortRow = {
  resultId: string;
  pathId: string | null;
  academicYearId: string;
  studentName: string;
  resultStatus: string;
  resultDecision: string | null;
  creditsEarned: number | null;
  rule: ProgressionRule | null;
  repeatCount: number;
  /** Décision déjà enregistrée pour ce résultat, si elle existe. */
  decidedOutcome: ProgressionOutcome | null;
};

export function cohortProposal(row: ProgressionCohortRow): ProgressionProposal {
  return proposeProgression({
    result: {
      status: row.resultStatus,
      decision: row.resultDecision,
      credits_earned: row.creditsEarned,
    },
    rule: row.rule,
    repeatCount: row.repeatCount,
  });
}

/** Décision par défaut du formulaire : la proposition, sinon rien d'imposé. */
export function defaultCohortOutcome(
  row: ProgressionCohortRow
): ProgressionOutcome | "" {
  if (row.decidedOutcome) return row.decidedOutcome;
  const proposal = cohortProposal(row);
  return proposal.state === "proposition" ? proposal.outcome : "";
}

export type CohortDecisionValidation =
  | { ok: true; isManual: boolean }
  | { ok: false; error: string };

/** Même garde que le serveur : écart ou absence de proposition = motif. */
export function validateCohortDecision(input: {
  row: ProgressionCohortRow;
  outcome: ProgressionOutcome | "";
  reason: string;
}): CohortDecisionValidation {
  if (!input.row.pathId) return { ok: false, error: "parcours_introuvable" };
  if (!input.outcome) return { ok: false, error: "decision_requise" };
  const check = checkProgressionDecision({
    outcome: input.outcome,
    proposal: cohortProposal(input.row),
    reason: input.reason,
  });
  if (!check.allowed) return { ok: false, error: check.error };
  return { ok: true, isManual: check.isManual };
}

export function progressionCohortErrorLabel(code: string): string {
  const labels: Record<string, string> = {
    parcours_introuvable:
      "Aucun parcours académique rattaché à cet étudiant : crée-le avant de décider.",
    decision_requise: "Choisis une décision de progression.",
    motif_decision_manuelle_requis:
      "Décision manuelle ou écart par rapport à la proposition : un motif écrit est obligatoire.",
    champs_invalides: "Décision invalide. Vérifie les champs.",
    ressource_introuvable: "Parcours ou année introuvable dans cet établissement.",
    niveau_invalide: "Niveau invalide pour ce programme.",
    resultat_invalide: "Résultat source invalide pour cet étudiant.",
    resultat_non_valide:
      "Seul un résultat validé en délibération ou publié peut fonder une progression.",
    decision_deja_enregistree:
      "Une décision de progression existe déjà pour ce parcours et cette année.",
    creation_impossible: "Enregistrement impossible pour le moment. Réessaie.",
    permission_academique_requise: "Ton rôle ne permet pas cette décision.",
    fonctionnalite_non_deployee:
      "Fonctionnalité non déployée : la migration correspondante n'est pas encore appliquée sur cet environnement.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
    erreur_base: "Erreur de base de données. Réessaie dans un instant.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie et réessaie.";
}

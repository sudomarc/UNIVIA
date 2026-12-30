/**
 * Grille de saisie des notes (#185) : logique pure de l'écran.
 *
 * L'écran ne décide de rien : chaque saisie passe par l'API tenant
 * `student-grades`, qui revérifie rôle, affectation active couvrant la
 * date (enseignant), barème configuré et historique. Ici on valide
 * seulement avant envoi, avec les mêmes règles pures que le serveur
 * (`grade-lifecycle`) : absence/dispense/manquante sans note, jamais
 * un zéro inventé ; soumission ≠ validation.
 */

import {
  checkGradeCorrection,
  checkGradeInput,
  type GradeState,
} from "./grade-lifecycle.ts";
import {
  assignmentCoversDate,
  type AssignmentPeriod,
} from "./teaching-assignment.ts";

export const GRADE_ENTRY_ROLES: readonly string[] = [
  "teacher",
  "registrar",
  "director",
  "admin",
];

export function canEnterGrades(role: string): boolean {
  return GRADE_ENTRY_ROLES.includes(role);
}

export const GRADE_STATE_LABELS: Record<GradeState, string> = {
  present: "Présent — note saisie",
  absent: "Absent",
  dispense: "Dispensé",
  manquante: "Note manquante",
};

export const GRADE_STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  submitted: "Soumise — en attente de validation",
  validated: "Validée",
  published: "Publiée",
  superseded: "Remplacée",
};

export const ASSESSMENT_TYPE_LABELS: Record<string, string> = {
  examen_terminal: "Examen terminal",
  controle_continu: "Contrôle continu",
  projet: "Projet",
  memoire: "Mémoire",
  stage: "Stage",
  oral: "Oral",
  rattrapage: "Rattrapage",
};

export type GradeComponentOption = {
  id: string;
  code: string;
  label: string;
  assessmentType: string;
  maxScore: number;
  ueId: string | null;
  ecId: string | null;
  ueLabel: string;
};

export type ExistingGrade = {
  score: number | null;
  gradeState: GradeState;
  status: string;
  revision: number;
};

export type GradeGridRow = {
  enrollmentId: string;
  studentName: string;
  existing: ExistingGrade | null;
};

export type GradeRowDraft = {
  gradeState: GradeState;
  scoreText: string;
  correctionReason: string;
};

export function draftFromExisting(existing: ExistingGrade | null): GradeRowDraft {
  if (!existing) return { gradeState: "present", scoreText: "", correctionReason: "" };
  return {
    gradeState: existing.gradeState,
    scoreText: existing.score === null ? "" : String(existing.score),
    correctionReason: "",
  };
}

/** Une ligne a-t-elle été modifiée par rapport à la note enregistrée ? */
export function isGradeRowChanged(
  existing: ExistingGrade | null,
  draft: GradeRowDraft
): boolean {
  if (!existing) {
    return draft.gradeState !== "present" || draft.scoreText.trim() !== "";
  }
  if (draft.gradeState !== existing.gradeState) return true;
  if (draft.gradeState !== "present") return false;
  const score = Number(draft.scoreText.replace(",", "."));
  return !Number.isFinite(score) || score !== existing.score;
}

export type GradeRowValidation =
  | { ok: true; score: number | null }
  | { ok: false; error: string };

/** Même validation que le serveur, avant envoi (barème, état, correction). */
export function validateGradeRow(input: {
  draft: GradeRowDraft;
  maxScore: number;
  existingStatus: string | null;
}): GradeRowValidation {
  const scoreText = input.draft.scoreText.trim().replace(",", ".");
  const checked = checkGradeInput({
    gradeState: input.draft.gradeState,
    score: scoreText === "" ? null : Number(scoreText),
    maxScore: input.maxScore,
  });
  if (!checked.allowed) return { ok: false, error: checked.error };
  const correction = checkGradeCorrection({
    previousStatus: input.existingStatus,
    reason: input.draft.correctionReason,
  });
  if (!correction.allowed) return { ok: false, error: correction.error };
  return { ok: true, score: checked.score };
}

export type TeacherAssignmentTarget = AssignmentPeriod & {
  ue_id: string | null;
  ec_id: string | null;
};

/**
 * Évaluations visibles par un enseignant : uniquement celles de ses
 * affectations actives couvrant la date (miroir de la garde serveur
 * de l'API `student-grades`, qui reste l'autorité).
 */
export function componentMatchesAssignments(
  component: Pick<GradeComponentOption, "ueId" | "ecId">,
  assignments: readonly TeacherAssignmentTarget[],
  date: string
): boolean {
  return assignments.some(
    (assignment) =>
      assignmentCoversDate(assignment, date) &&
      ((component.ueId !== null && assignment.ue_id === component.ueId) ||
        (component.ecId !== null && assignment.ec_id === component.ecId))
  );
}

/** Libellés français des codes d'erreur de l'API de saisie des notes. */
export function gradeEntryErrorLabel(code: string): string {
  const labels: Record<string, string> = {
    permission_academique_requise: "Ton rôle ne permet pas la saisie des notes.",
    hors_affectation:
      "Hors de tes affectations actives : tu ne peux saisir que tes évaluations autorisées.",
    fonctionnalite_non_deployee:
      "Fonctionnalité non déployée : la migration correspondante n'est pas encore appliquée sur cet environnement.",
    evaluation_introuvable: "Évaluation introuvable dans cet établissement.",
    evaluation_hors_ue: "Cette évaluation ne correspond pas à l'UE de l'étudiant.",
    inscription_pedagogique_introuvable:
      "Inscription pédagogique introuvable dans cet établissement.",
    champs_invalides: "Saisie invalide. Vérifie l'état et la note.",
    bareme_invalide: "Barème de l'évaluation invalide. Contacte la Scolarité.",
    note_invalide: "Note invalide : un nombre positif est requis.",
    note_hors_bareme: "Note au-dessus du maximum du barème configuré.",
    note_interdite_pour_cet_etat:
      "Aucune note ne peut accompagner un état absence, dispense ou manquante.",
    motif_correction_requis:
      "Correction d'une note validée/publiée : un motif écrit est obligatoire.",
    resultat_publie_verrouille:
      "Résultat déjà publié : les notes sont verrouillées, correction via la Scolarité.",
    correction_post_publication_reservee:
      "Correction après publication réservée à la Scolarité et à la Direction : signale l'erreur à la Scolarité.",
    correction_post_publication_soumission_requise:
      "Une correction après publication se soumet à validation, jamais en brouillon.",
    correction_deja_en_attente_validation:
      "Une correction de cette note attend déjà sa validation.",
    note_publiee_introuvable:
      "Aucune note publiée à corriger pour cet étudiant et cette évaluation.",
    validation_par_auteur_refusee:
      "L'auteur d'une correction ne peut pas la valider lui-même.",
    saisie_note_impossible: "Saisie impossible pour le moment. Réessaie.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
    erreur_base: "Erreur de base de données. Réessaie dans un instant.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie et réessaie.";
}

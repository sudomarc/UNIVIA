/**
 * Étudiant en lecture seule (décision Patrick, 2026-12-23, #595).
 *
 * Remplace le modèle #538 « étudiant qui agit » : l'étudiant consulte
 * ses notes, les informations de l'école et ses paiements en attente
 * sur le web, mais ne crée plus aucune demande (attestation,
 * justificatif, paiement déclaré, contestation, option, rendez-vous).
 * Ces démarches se font au guichet, où l'école saisit et agit.
 * Les types historiques restent au catalogue pour afficher les
 * anciennes demandes ; aucun n'est créable depuis le web.
 */
import {
  ACTION_REQUEST_CATALOG,
  checkActionRequestInput,
  type ActionRequestType,
} from "./action-requests.ts";

/** Aucun type créable par un étudiant : liste vide par décision. */
export const STUDENT_ACTION_TYPES: readonly ActionRequestType[] = (
  Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[]
).filter((type) => ACTION_REQUEST_CATALOG[type].requesters.includes("student"));

/** Refus explicite systématique (403 lecture seule), quel que soit le corps. */
export function checkStudentActionInput(body: Record<string, unknown>) {
  return checkActionRequestInput(body, "student");
}

/** Libellés historiques, pour l'affichage des anciennes demandes uniquement. */
export const STUDENT_ACTION_LABELS: Record<string, string> = {
  attestation: "Demande d'attestation (au guichet)",
  certificate: "Demande de certificat (au guichet)",
  absence_justification: "Justificatif d'absence (au guichet)",
  payment_declaration: "Paiement (au guichet)",
  grade_contestation: "Contestation de note (au guichet)",
  option_enrollment: "Inscription à une option (au guichet)",
  appointment: "Rendez-vous scolarité (au guichet)",
};

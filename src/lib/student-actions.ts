/**
 * Étudiant qui agit (#538) : demandes du portail étudiant branchées
 * sur le moteur #533. L'étudiant ne crée que ses propres demandes,
 * routées vers la scolarité ou la comptabilité ; son identité vient
 * du lien compte ↔ étudiant, jamais d'un identifiant client.
 */
import {
  ACTION_REQUEST_CATALOG,
  checkActionRequestInput,
  type ActionRequestType,
} from "./action-requests.ts";

export const STUDENT_ACTION_TYPES: readonly ActionRequestType[] = (
  Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[]
).filter((type) => ACTION_REQUEST_CATALOG[type].requesters.includes("student"));

export function checkStudentActionInput(body: Record<string, unknown>) {
  // Un student_id client différent est refusé en amont par la route ;
  // ici on ne valide que le contenu de la demande.
  return checkActionRequestInput(body, "student");
}

/** Libellés d'action proposés dans le portail, dans l'ordre d'usage. */
export const STUDENT_ACTION_LABELS: Record<string, string> = {
  attestation: "Demander une attestation",
  certificate: "Demander un certificat",
  absence_justification: "Justifier une absence",
  payment_declaration: "Déclarer un paiement",
  grade_contestation: "Contester une note",
  option_enrollment: "S'inscrire à une option",
  appointment: "Prendre rendez-vous avec la scolarité",
};

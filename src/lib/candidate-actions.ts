/**
 * Candidat jusqu'au bout (#539) : compléter son dossier, déclarer
 * les frais, prendre rendez-vous — via le moteur #533, routé vers
 * admissions ou comptabilité. L'école vient de sa candidature,
 * jamais d'un identifiant client libre.
 */
import {
  ACTION_REQUEST_CATALOG,
  checkActionRequestInput,
  type ActionRequestType,
} from "./action-requests.ts";

export const CANDIDATE_ACTION_TYPES: readonly ActionRequestType[] = (
  Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[]
).filter((type) => ACTION_REQUEST_CATALOG[type].requesters.includes("candidate"));

export function checkCandidateActionInput(body: Record<string, unknown>) {
  return checkActionRequestInput(body, "candidate");
}

/** La candidature doit appartenir au candidat connecté. */
export function candidateOwnsApplication(
  application: { candidate_id: string; school_id: string } | null,
  candidateUserId: string
): boolean {
  return !!application && application.candidate_id === candidateUserId;
}

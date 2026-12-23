/**
 * Parent en lecture seule (décision Patrick, 2026-12-23, #595).
 *
 * Remplace le modèle #540 « parent qui répond » : le parent consulte
 * (notes, informations de l'école, paiements en attente, présences)
 * mais ne crée aucune demande depuis le web — ni justificatif, ni
 * paiement déclaré, ni autorisation de sortie, ni message. Tout passe
 * par le guichet. Le refus vaut même si le portail parent dormant est
 * activé et le lien validé : l'activation ne rouvre que la consultation.
 */
import {
  ACTION_REQUEST_CATALOG,
  READ_ONLY_ERROR,
  type ActionRequestType,
} from "./action-requests.ts";
import { guardianPortalEnabled, type GuardianLink } from "./guardian-portal.ts";

/** Aucun type créable par un parent : liste vide par décision. */
export const GUARDIAN_ACTION_TYPES: readonly ActionRequestType[] = (
  Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[]
).filter((type) => ACTION_REQUEST_CATALOG[type].requesters.includes("guardian"));

/** Refus explicite systématique (403 lecture seule), lien et activation indifférents. */
export function checkGuardianActionInput(
  body: Record<string, unknown>,
  link: GuardianLink | null,
  input: { schoolId: string; studentId: string },
  enabled: boolean = guardianPortalEnabled()
) {
  // Paramètres conservés pour compatibilité d'appel, volontairement
  // ignorés : le refus lecture seule ne dépend d'aucun d'eux.
  void body;
  void link;
  void input;
  void enabled;
  return { ok: false as const, error: READ_ONLY_ERROR, status: 403 as const };
}

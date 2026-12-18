/**
 * Écran opérateur plateforme (#210/#213) : libellés et gardes d'affichage.
 *
 * L'écran ne fait que refléter le comportement réel du serveur : les
 * transitions proposées sont celles de la machine à états, le motif est
 * exigé pour suspendre/résilier, et les étapes manuelles de
 * provisionnement (invitation du Directeur, porte d'acceptation) ne
 * sont jamais présentées comme exécutables ici.
 */

import {
  SUBSCRIPTION_TRANSITIONS,
  type SubscriptionStatus,
} from "./subscription-lifecycle.ts";
import { PROVISIONING_STEPS, type ProvisioningStep } from "./provisioning.ts";

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trial: "Essai",
  active: "Actif",
  past_due: "En retard",
  paused: "Suspendu",
  cancelled: "Résilié",
  expired: "Expiré",
};

export const PROVISIONING_STEP_LABEL: Record<ProvisioningStep, string> = {
  validate_input: "Valider les informations",
  create_tenant: "Créer l’établissement",
  create_subscription: "Créer l’abonnement initial",
  resolve_entitlements: "Résoudre les entitlements",
  invite_director: "Inviter le premier Directeur (manuel)",
  init_academic_settings: "Initialiser les réglages académiques",
  verify_isolation: "Vérifier l’isolation du tenant",
  acceptance_gate: "Porte d’acceptation humaine (manuelle)",
};

/** Étapes qui restent humaines : aucun e-mail réel, aucune validation auto. */
export const MANUAL_PROVISIONING_STEPS: ReadonlySet<ProvisioningStep> = new Set([
  "invite_director",
  "acceptance_gate",
]);

/** Transitions proposables depuis un état, selon la machine à états serveur. */
export function allowedSubscriptionTransitions(
  from: string
): SubscriptionStatus[] {
  const transitions = SUBSCRIPTION_TRANSITIONS[from as SubscriptionStatus];
  return transitions ? [...transitions] : [];
}

/** Motif obligatoire pour suspendre ou résilier, comme côté serveur. */
export function transitionReasonRequired(to: string): boolean {
  return to === "paused" || to === "cancelled";
}

export function checkTransitionReason(to: string, reason: string): boolean {
  if (!transitionReasonRequired(to)) return true;
  const trimmed = reason.trim();
  return trimmed.length >= 3 && trimmed.length <= 500;
}

/**
 * Une étape est actionnable si elle n'est ni terminée ni manuelle et si
 * toutes les étapes serveur précédentes sont terminées (même règle que
 * la route d'avancement).
 */
export function provisioningStepActionable(
  step: ProvisioningStep,
  statuses: Partial<Record<ProvisioningStep, string>>
): boolean {
  if (MANUAL_PROVISIONING_STEPS.has(step)) return false;
  if (statuses[step] === "done") return false;
  const index = PROVISIONING_STEPS.indexOf(step);
  return PROVISIONING_STEPS.slice(0, index).every(
    (previous) =>
      MANUAL_PROVISIONING_STEPS.has(previous) || statuses[previous] === "done"
  );
}

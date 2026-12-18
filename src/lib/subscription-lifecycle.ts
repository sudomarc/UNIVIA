/**
 * Cycle de vie des abonnements SaaS (#210).
 *
 * États : essai, actif, en retard, suspendu, résilié, expiré (dérivé
 * des dates). Transitions autorisées et tracées avec acteur et motif ;
 * aucune suspension automatique sans règle contractuelle validée.
 * L'activation et la suspension relèvent de la plateforme, jamais du
 * tenant lui-même. Après suspension/résiliation : lecture et export
 * des données historiques, écriture refusée.
 */

export type SubscriptionStatus =
  | "trial"
  | "active"
  | "past_due"
  | "paused"
  | "cancelled"
  | "expired";

export const SUBSCRIPTION_TRANSITIONS: Readonly<
  Record<SubscriptionStatus, readonly SubscriptionStatus[]>
> = {
  trial: ["active", "cancelled", "expired"],
  active: ["past_due", "paused", "cancelled", "expired"],
  past_due: ["active", "paused", "cancelled", "expired"],
  paused: ["active", "cancelled"],
  cancelled: [],
  expired: ["active", "cancelled"],
};

export type TransitionInput = {
  from: SubscriptionStatus;
  to: SubscriptionStatus;
  actorRole: string;
  reason?: string | null;
  automatic?: boolean;
  contractRuleValidated?: boolean;
};

export type TransitionDecision =
  | { ok: true }
  | { ok: false; error: string };

export function decideSubscriptionTransition(
  input: TransitionInput
): TransitionDecision {
  if (!SUBSCRIPTION_TRANSITIONS[input.from].includes(input.to)) {
    return { ok: false, error: "transition_abonnement_interdite" };
  }
  // Activation, suspension et réactivation : plateforme uniquement.
  if (
    (input.to === "active" || input.to === "paused") &&
    input.actorRole !== "dev" &&
    input.actorRole !== "platform"
  ) {
    return { ok: false, error: "transition_plateforme_requise" };
  }
  if (input.to === "paused" || input.to === "cancelled") {
    const reason = (input.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 500) {
      return { ok: false, error: "motif_transition_requis" };
    }
  }
  // Jamais de suspension imprévisible : l'automatique exige une règle
  // contractuelle validée, sinon décision humaine tracée.
  if (input.automatic && input.to === "paused" && !input.contractRuleValidated) {
    return { ok: false, error: "suspension_automatique_sans_regle_validee" };
  }
  return { ok: true };
}

export type SubscriptionDates = {
  status: string;
  current_period_end: string;
  trial_end?: string | null;
  grace_period_days?: number | null;
};

/** État effectif à une date : expiré/en retard dérivés, jamais stockés faux. */
export function effectiveSubscriptionStatus(
  subscription: SubscriptionDates,
  now: Date = new Date()
): SubscriptionStatus {
  const status = subscription.status as SubscriptionStatus;
  if (status === "cancelled" || status === "paused") return status;
  const periodEnd = new Date(subscription.current_period_end).getTime();
  const graceMs = (subscription.grace_period_days ?? 0) * 24 * 60 * 60 * 1000;
  if (status === "trial") {
    const trialEnd = subscription.trial_end
      ? new Date(subscription.trial_end).getTime()
      : periodEnd;
    return now.getTime() > trialEnd ? "expired" : "trial";
  }
  if (now.getTime() <= periodEnd) return "active";
  if (now.getTime() <= periodEnd + graceMs) return "past_due";
  return "expired";
}

/** Entitlements actifs : essai/actif, et en retard pendant la grâce. */
export function entitlementsActive(
  subscription: SubscriptionDates,
  now: Date = new Date()
): boolean {
  const effective = effectiveSubscriptionStatus(subscription, now);
  return effective === "trial" || effective === "active" || effective === "past_due";
}

/**
 * Politique données après suspension/résiliation/expiration :
 * lecture et export conservés, écriture refusée, rien supprimé.
 */
export function subscriptionDataAccess(status: SubscriptionStatus): {
  read: boolean;
  export: boolean;
  write: boolean;
} {
  if (status === "trial" || status === "active" || status === "past_due") {
    return { read: true, export: true, write: true };
  }
  return { read: true, export: true, write: false };
}

export const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "trial",
  "active",
  "past_due",
  "paused",
  "cancelled",
  "expired",
];

/**
 * Validation d'entrée d'une transition plateforme (#210) : la route
 * plateforme est manuelle uniquement — aucune transition automatique
 * n'est acceptée par cette surface, motif obligatoire pour suspendre
 * ou résilier (revérifié par decideSubscriptionTransition).
 */
export function checkPlatformTransitionInput(input: {
  to_status?: unknown;
  reason?: unknown;
  automatic?: unknown;
}):
  | { ok: true; value: { to: SubscriptionStatus; reason: string | null } }
  | { ok: false; error: string } {
  if (input.automatic === true) {
    return { ok: false, error: "transition_automatique_non_autorisee" };
  }
  const to = typeof input.to_status === "string" ? input.to_status : "";
  if (!(SUBSCRIPTION_STATUSES as readonly string[]).includes(to)) {
    return { ok: false, error: "statut_cible_invalide" };
  }
  const reason =
    typeof input.reason === "string" && input.reason.trim()
      ? input.reason.trim()
      : null;
  if (reason !== null && (reason.length < 3 || reason.length > 500)) {
    return { ok: false, error: "motif_transition_requis" };
  }
  return { ok: true, value: { to: to as SubscriptionStatus, reason } };
}

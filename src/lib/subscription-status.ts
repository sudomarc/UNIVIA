export type SubscriptionStatus =
  | "active"
  | "trial"
  | "past_due"
  | "grace_period"
  | "suspended"
  | "cancelled"
  | "expired";

export interface SubscriptionRecord {
  plan_id: string | null;
  status: string;
  current_period_end: string | null;
  trial_end: string | null;
  grace_period_days: number | null;
  last_payment_at: string | null;
}

export interface SubscriptionStatusResult {
  status: SubscriptionStatus;
  planCode: string | null;
  isActive: boolean;
  isInGracePeriod: boolean;
  gracePeriodEndsAt: string | null;
}

/**
 * Resolve a subscription using half-open time windows:
 * - paid period: now < current_period_end
 * - grace period: current_period_end <= now < grace_period_end
 *
 * At the end of the configured grace period, an overdue subscription becomes
 * suspended. Explicit suspension is never undone by a future period-end date.
 */
export function calculateSubscriptionStatus(
  subscription: SubscriptionRecord | null,
  now: Date = new Date(),
  planCode: string | null = null
): SubscriptionStatusResult {
  if (!subscription) {
    return {
      status: "expired",
      planCode: null,
      isActive: false,
      isInGracePeriod: false,
      gracePeriodEndsAt: null,
    };
  }

  const nowMs = now.getTime();
  const periodEndMs = subscription.current_period_end
    ? new Date(subscription.current_period_end).getTime()
    : Number.NaN;
  const trialEndMs = subscription.trial_end
    ? new Date(subscription.trial_end).getTime()
    : Number.NaN;
  const configuredGraceDays = subscription.grace_period_days;
  const gracePeriodDays =
    typeof configuredGraceDays === "number" && Number.isFinite(configuredGraceDays)
      ? Math.max(0, Math.floor(configuredGraceDays))
      : 7;
  const gracePeriodEndMs = periodEndMs + gracePeriodDays * 24 * 60 * 60 * 1000;
  const validPeriodEnd = Number.isFinite(periodEndMs);
  const isInGracePeriod =
    validPeriodEnd &&
    gracePeriodDays > 0 &&
    nowMs >= periodEndMs &&
    nowMs < gracePeriodEndMs;

  let status: SubscriptionStatus;
  if (subscription.status === "suspended") {
    status = "suspended";
  } else if (Number.isFinite(trialEndMs) && nowMs < trialEndMs) {
    status = "trial";
  } else if (validPeriodEnd && nowMs < periodEndMs) {
    status = "active";
  } else if (isInGracePeriod) {
    status = "grace_period";
  } else if (subscription.status === "past_due") {
    status = "suspended";
  } else if (subscription.status === "cancelled") {
    status = "cancelled";
  } else {
    status = "expired";
  }

  return {
    status,
    planCode,
    isActive: status === "active" || status === "trial",
    isInGracePeriod,
    gracePeriodEndsAt: isInGracePeriod ? new Date(gracePeriodEndMs).toISOString() : null,
  };
}

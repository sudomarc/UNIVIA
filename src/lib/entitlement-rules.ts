import type { ModuleCode } from "./entitlements-catalog";
import type { SchoolCapability } from "./school-permissions";

export const ENTITLEMENT_GRACE_PERIOD_DAYS = 7;

export type EffectiveSubscriptionStatus =
  | "active"
  | "trial"
  | "past_due"
  | "grace_period"
  | "suspended"
  | "cancelled";

export type SubscriptionStatusInput = {
  status?: string | null;
  current_period_end?: string | null;
  trial_end?: string | null;
};

export type SubscriptionStatusResult = {
  status: EffectiveSubscriptionStatus;
  isActive: boolean;
  isInGracePeriod: boolean;
  periodEndsAt: string | null;
  gracePeriodEndsAt: string | null;
};

const denied = (status: "suspended" | "cancelled"): SubscriptionStatusResult => ({
  status,
  isActive: false,
  isInGracePeriod: false,
  periodEndsAt: null,
  gracePeriodEndsAt: null,
});

/**
 * Computes subscription access from the persisted subscription row.
 * "paused" is the schema's manual suspension status; it always overrides dates.
 * DEC-040 fixes grace at seven days after the effective billing/trial end.
 */
export function calculateSubscriptionStatus(
  subscription: SubscriptionStatusInput | null | undefined,
  now: Date = new Date()
): SubscriptionStatusResult {
  if (!subscription || !Number.isFinite(now.getTime())) return denied("suspended");

  const rawStatus = String(subscription.status ?? "").toLowerCase();
  if (rawStatus === "paused" || rawStatus === "suspended") return denied("suspended");
  if (rawStatus === "cancelled") return denied("cancelled");
  if (!["active", "trial", "past_due"].includes(rawStatus)) return denied("suspended");

  const periodEnd = Date.parse(String(subscription.current_period_end ?? ""));
  if (!Number.isFinite(periodEnd)) return denied("suspended");

  let effectiveEnd = periodEnd;
  if (rawStatus === "trial" && subscription.trial_end) {
    const trialEnd = Date.parse(subscription.trial_end);
    if (!Number.isFinite(trialEnd)) return denied("suspended");
    effectiveEnd = Math.min(periodEnd, trialEnd);
  }

  const periodEndsAt = new Date(effectiveEnd).toISOString();
  const graceEnd = effectiveEnd + ENTITLEMENT_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
  const gracePeriodEndsAt = new Date(graceEnd).toISOString();

  if (now.getTime() <= effectiveEnd) {
    return {
      status: rawStatus as "active" | "trial" | "past_due",
      isActive: true,
      isInGracePeriod: false,
      periodEndsAt,
      gracePeriodEndsAt,
    };
  }

  if (now.getTime() <= graceEnd) {
    return {
      status: "grace_period",
      isActive: false,
      isInGracePeriod: true,
      periodEndsAt,
      gracePeriodEndsAt,
    };
  }

  return {
    status: "suspended",
    isActive: false,
    isInGracePeriod: false,
    periodEndsAt,
    gracePeriodEndsAt,
  };
}

const MODULE_CODES = new Set<ModuleCode>([
  "core",
  "academic",
  "academic_advanced",
  "finance",
  "admin",
  "communication",
  "admissions",
]);

export function isModuleCode(value: unknown): value is ModuleCode {
  return typeof value === "string" && MODULE_CODES.has(value as ModuleCode);
}

export function capabilityToModule(capability: SchoolCapability): ModuleCode {
  switch (capability) {
    case "school_read":
      return "core";
    case "academic_read":
    case "academic_write":
    case "teacher_workspace":
      return "academic";
    case "finance_read":
    case "finance_write":
    case "student_finance_read":
      return "finance";
    case "admissions_read":
    case "admissions_write":
      return "admissions";
  }
}

import "server-only";

import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { isSchoolRole, roleCanAccess, type SchoolCapability, type SchoolRole } from "@/lib/school-permissions";
import { calculateSubscriptionStatus, isModuleCode } from "@/lib/entitlement-rules";
import type { ModuleCode, PlanCode, SchoolEntitlements } from "@/lib/entitlements-catalog";

export class EntitlementError extends Error {
  readonly status: number;
  readonly details: Record<string, unknown>;

  constructor(message: string, status = 403, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "EntitlementError";
    this.status = status;
    this.details = details;
  }
}

export type RequireModuleAccessOptions = {
  requiredModule: ModuleCode;
  requiredCapability?: SchoolCapability;
  expectedSchoolId?: string;
  allowGracePeriod?: boolean;
  allowSuspendedForCoreOperations?: boolean;
  /** Explicit opt-in for active platform developers using demo datasets. */
  allowPlatformDev?: boolean;
};

export type EntitlementsResult = {
  ok: true;
  hasAccess: true;
  userId: string;
  schoolId: string;
  schoolSlug: string;
  userRole: SchoolRole | "dev";
  entitlements: SchoolEntitlements;
  activeModules: ModuleCode[];
  subscription: {
    status: string;
    isActive: boolean;
    isInGracePeriod: boolean;
    periodEndsAt: string | null;
    gracePeriodEndsAt: string | null;
    planCode: string;
    planName: string;
  };
};

function noSubscriptionEntitlements(schoolId: string): SchoolEntitlements {
  return {
    school_id: schoolId,
    plan_id: null,
    subscription_status: null,
    active_modules: ["core"],
    max_users: 10,
    max_students: 500,
    max_storage_gb: 1,
    can_use_module_academic: false,
    can_use_module_finance: false,
    can_use_module_admin: false,
    can_use_module_communication: false,
    can_use_module_admissions: false,
  };
}

/**
 * Canonical server-side gate:
 * verified identity -> active membership -> server-resolved tenant ->
 * role capability -> subscription state -> plan module.
 *
 * Subscription and plan tables are read with the service-role client because
 * subscription RLS is intentionally role-restricted. Every privileged query
 * is scoped to the school_id obtained from the verified membership.
 */
export async function requireModuleAccess(
  accessToken: string,
  options: RequireModuleAccessOptions
): Promise<EntitlementsResult> {
  if (!accessToken?.trim()) {
    throw new EntitlementError("session_requise", 401);
  }
  if (!isModuleCode(options.requiredModule)) {
    throw new EntitlementError("module_invalide", 403);
  }

  const userClient = createServerSupabase(accessToken);
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  const user = authData?.user;
  if (authError || !user) {
    throw new EntitlementError("session_invalide", 401);
  }

  let isPlatformDev = false;
  if (options.allowPlatformDev === true) {
    const { data: platformRole, error: platformRoleError } = await userClient
      .from("app_user_roles")
      .select("role,is_active")
      .eq("user_id", user.id)
      .maybeSingle();
    if (platformRoleError) {
      throw new EntitlementError("role_plateforme_indisponible", 503, {
        code: platformRoleError.code ?? null,
      });
    }
    isPlatformDev =
      platformRole?.role === "dev" &&
      platformRole?.is_active === true;
  }

  const { data: membership, error: membershipError } = await userClient
    .from("school_memberships")
    .select("school_id,role,status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) {
    throw new EntitlementError("membership_indisponible", 503, {
      code: membershipError.code ?? null,
    });
  }
  if (!membership || membership.status !== "active" || !isSchoolRole(membership.role)) {
    throw new EntitlementError("membership_active_requis", 403);
  }

  const schoolId = String(membership.school_id);
  if (options.expectedSchoolId && options.expectedSchoolId !== schoolId) {
    throw new EntitlementError("acces_etablissement_refuse", 403);
  }
  if (
    !isPlatformDev &&
    options.requiredCapability &&
    !roleCanAccess(membership.role, options.requiredCapability)
  ) {
    throw new EntitlementError("permission_requise", 403, {
      capability: options.requiredCapability,
    });
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    throw new EntitlementError("configuration_admin_indisponible", 503);
  }

  const { data: school, error: schoolError } = await admin
    .from("schools")
    .select("id,name,slug,status")
    .eq("id", schoolId)
    .maybeSingle();

  if (schoolError) {
    throw new EntitlementError("etablissement_indisponible", 503, {
      code: schoolError.code ?? null,
    });
  }
  if (!school || school.status !== "active") {
    throw new EntitlementError("etablissement_inactif", 403);
  }

  // Platform DEV may bypass plan/module/capability checks only when explicitly
  // opted in by a demo-capable route. Identity, active membership and tenant
  // are still verified server-side; no cross-tenant/global bypass is granted.
  if (isPlatformDev) {
    const modules: ModuleCode[] = [
      "core",
      "academic",
      "finance",
      "admin",
      "communication",
      "admissions",
    ];
    const devEntitlements: SchoolEntitlements = {
      school_id: schoolId,
      plan_id: null,
      subscription_status: "active",
      active_modules: modules,
      max_users: 0,
      max_students: 0,
      max_storage_gb: 0,
      can_use_module_academic: true,
      can_use_module_finance: true,
      can_use_module_admin: true,
      can_use_module_communication: true,
      can_use_module_admissions: true,
    };
    return {
      ok: true,
      hasAccess: true,
      userId: user.id,
      schoolId,
      schoolSlug: String(school.slug),
      userRole: "dev",
      entitlements: devEntitlements,
      activeModules: modules,
      subscription: {
        status: "active",
        isActive: true,
        isInGracePeriod: false,
        periodEndsAt: null,
        gracePeriodEndsAt: null,
        planCode: "enterprise",
        planName: "Platform DEV",
      },
    };
  }

  const { data: subscription, error: subscriptionError } = await admin
    .from("school_subscriptions")
    .select("id,school_id,plan_id,status,current_period_end,trial_end")
    .eq("school_id", schoolId)
    .maybeSingle();

  if (subscriptionError) {
    throw new EntitlementError("abonnement_indisponible", 503, {
      code: subscriptionError.code ?? null,
    });
  }

  // Existing product behaviour: no subscription row means core only.
  if (!subscription) {
    if (options.requiredModule !== "core") {
      throw new EntitlementError("abonnement_requis", 403);
    }
    return {
      ok: true,
      hasAccess: true,
      userId: user.id,
      schoolId,
      schoolSlug: String(school.slug),
      userRole: membership.role,
      entitlements: noSubscriptionEntitlements(schoolId),
      activeModules: ["core"],
      subscription: {
        status: "none",
        isActive: false,
        isInGracePeriod: false,
        periodEndsAt: null,
        gracePeriodEndsAt: null,
        planCode: "none",
        planName: "Sans abonnement",
      },
    };
  }

  const subscriptionStatus = calculateSubscriptionStatus(subscription);
  const allowGrace = options.allowGracePeriod !== false;
  const allowSuspendedCore =
    options.allowSuspendedForCoreOperations === true &&
    options.requiredModule === "core" &&
    membership.role === "director" &&
    subscriptionStatus.status === "suspended";

  if (
    !subscriptionStatus.isActive &&
    !(allowGrace && subscriptionStatus.isInGracePeriod) &&
    !allowSuspendedCore
  ) {
    throw new EntitlementError("abonnement_inactif", 403, {
      subscriptionStatus: subscriptionStatus.status,
      periodEndsAt: subscriptionStatus.periodEndsAt,
      gracePeriodEndsAt: subscriptionStatus.gracePeriodEndsAt,
    });
  }

  if (!subscription.plan_id) {
    throw new EntitlementError("plan_indisponible", 503);
  }

  const { data: plan, error: planError } = await admin
    .from("plans")
    .select("id,code,name,max_users_per_school,max_students_per_school,max_storage_gb")
    .eq("id", subscription.plan_id)
    .maybeSingle();

  if (planError || !plan || typeof plan.code !== "string" || !plan.code.trim()) {
    throw new EntitlementError("plan_indisponible", 503, {
      code: planError?.code ?? null,
    });
  }

  const { data: planModules, error: planModulesError } = await admin
    .from("plan_modules")
    .select("module_id")
    .eq("plan_id", plan.id)
    .eq("is_included", true);

  if (planModulesError) {
    throw new EntitlementError("modules_du_plan_indisponibles", 503, {
      code: planModulesError.code ?? null,
    });
  }

  const moduleIds = (planModules ?? []).map((row) => row.module_id).filter(Boolean);
  let moduleRows: Array<{ id: string; code: string }> = [];
  if (moduleIds.length) {
    const { data, error } = await admin
      .from("modules")
      .select("id,code")
      .in("id", moduleIds);
    if (error) {
      throw new EntitlementError("modules_indisponibles", 503, {
        code: error.code ?? null,
      });
    }
    moduleRows = (data ?? []) as Array<{ id: string; code: string }>;
  }

  const activeModules: ModuleCode[] = [
    "core",
    ...moduleRows.map((row) => row.code).filter(isModuleCode).filter((code) => code !== "core"),
  ];

  if (!activeModules.includes(options.requiredModule)) {
    throw new EntitlementError("module_non_inclus", 403, {
      requiredModule: options.requiredModule,
      planCode: plan.code,
    });
  }

  const entitlements: SchoolEntitlements = {
    school_id: schoolId,
    plan_id: String(plan.id),
    subscription_status: subscriptionStatus.status,
    active_modules: activeModules,
    max_users: Number(plan.max_users_per_school ?? 0),
    max_students: Number(plan.max_students_per_school ?? 0),
    max_storage_gb: Number(plan.max_storage_gb ?? 0),
    can_use_module_academic: activeModules.includes("academic"),
    can_use_module_finance: activeModules.includes("finance"),
    can_use_module_admin: activeModules.includes("admin"),
    can_use_module_communication: activeModules.includes("communication"),
    can_use_module_admissions: activeModules.includes("admissions"),
  };

  return {
    ok: true,
    hasAccess: true,
    userId: user.id,
    schoolId,
    schoolSlug: String(school.slug),
    userRole: membership.role,
    entitlements,
    activeModules,
    subscription: {
      status: subscriptionStatus.status,
      isActive: subscriptionStatus.isActive,
      isInGracePeriod: subscriptionStatus.isInGracePeriod,
      periodEndsAt: subscriptionStatus.periodEndsAt,
      gracePeriodEndsAt: subscriptionStatus.gracePeriodEndsAt,
      planCode: String(plan.code),
      planName: String(plan.name ?? plan.code),
    },
  };
}

export const checkEntitlements = requireModuleAccess;

export async function checkSchoolModuleAccess(
  accessToken: string,
  moduleCode: ModuleCode
): Promise<{ hasAccess: boolean; entitlements: SchoolEntitlements | null; error?: string }> {
  try {
    const result = await requireModuleAccess(accessToken, {
      requiredModule: moduleCode,
      allowGracePeriod: true,
    });
    return { hasAccess: true, entitlements: result.entitlements };
  } catch (error) {
    return {
      hasAccess: false,
      entitlements: null,
      error: error instanceof EntitlementError ? error.message : "verification_entitlements_echouee",
    };
  }
}

export async function getSchoolEntitlements(
  accessToken: string,
  schoolId: string
): Promise<SchoolEntitlements | null> {
  try {
    const result = await requireModuleAccess(accessToken, {
      requiredModule: "core",
      expectedSchoolId: schoolId,
      allowGracePeriod: true,
      allowSuspendedForCoreOperations: false,
    });
    return result.entitlements;
  } catch {
    return null;
  }
}

export async function requireActiveSubscription(accessToken: string): Promise<
  | { ok: true; schoolId: string; planCode: PlanCode; expiresAt: string }
  | { ok: false; error: string }
> {
  try {
    const result = await requireModuleAccess(accessToken, {
      requiredModule: "core",
      allowGracePeriod: false,
    });
    const knownPlans = new Set<PlanCode>(["starter", "professional", "enterprise"]);
    if (!knownPlans.has(result.subscription.planCode as PlanCode)) {
      return { ok: false, error: "plan_code_inconnu" };
    }
    if (!result.subscription.periodEndsAt) {
      return { ok: false, error: "abonnement_inactif" };
    }
    return {
      ok: true,
      schoolId: result.schoolId,
      planCode: result.subscription.planCode as PlanCode,
      expiresAt: result.subscription.periodEndsAt,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof EntitlementError ? error.message : "verification_entitlements_echouee",
    };
  }
}

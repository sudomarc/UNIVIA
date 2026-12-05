"use server";

import { createServerSupabase } from "@/lib/auth";
import { ModuleCode, SchoolEntitlements } from "@/lib/entitlements-catalog";
import { SchoolRole, SchoolCapability, roleCanAccess } from "@/lib/school-permissions";

/**
 * États possibles du cycle de vie d'un abonnement.
 * Doit correspondre aux valeurs de `school_subscriptions.status`.
 */
export type SubscriptionStatus =
  | "active"
  | "trial"
  | "past_due"
  | "grace_period"
  | "suspended"
  | "cancelled"
  | "expired";

/**
 * Résultat de vérification d'entitlement complet.
 */
export interface EntitlementCheckResult {
  ok: boolean;
  // Identité et appartenance
  userId: string;
  schoolId: string;
  schoolSlug: string;
  userRole: SchoolRole;

  // Abonnement et entitlements
  subscription: {
    status: SubscriptionStatus;
    planCode: string | null;
    currentPeriodEnd: string | null;
    trialEnd: string | null;
    gracePeriodDays: number;
    gracePeriodEndsAt: string | null;
    isInGracePeriod: boolean;
    isActive: boolean;
    hasAccessToModule: boolean;
  };

  // Modules
  entitlements: SchoolEntitlements | null;
  activeModules: ModuleCode[];

  // Permissions utilisateur
  permissions: {
    capabilities: SchoolCapability[];
    canAccessModule: boolean;
  };

  // Erreurs
  error?: string;
  status?: 401 | 403 | 400;
}

/**
 * Options pour la vérification d'entitlement.
 */
export interface CheckEntitlementsOptions {
  /** Code du module requis (core, academic, finance, admin, communication, admissions) */
  requiredModule?: ModuleCode;
  /** Capacité requise pour l'opération (ex: finance_read, academic_write) */
  requiredCapability?: SchoolCapability;
  /** Si true, n'exige pas de membership actif (pour endpoints DEV/platform) */
  allowPlatformDev?: boolean;
  /** Si true, autorise l'accès même si l'abonnement est en période de grâce */
  allowGracePeriod?: boolean;
  /** Si true, n'exige pas le module (vérifie seulement auth/tenant/permissions) */
  skipModuleCheck?: boolean;
}

/**
 * Vérifie l'entitlement complet pour une école/utilisateur.
 * Combine : identité, membership, statut école, abonnement, modules, permissions.
 */
export async function checkEntitlements(
  accessToken: string,
  options: CheckEntitlementsOptions = {}
): Promise<EntitlementCheckResult> {
  const {
    requiredModule = "core",
    requiredCapability,
    allowPlatformDev = false,
    allowGracePeriod = false,
    skipModuleCheck = false,
  } = options;

  const supabase = createServerSupabase(accessToken);

  // 1. Vérifier l'identité utilisateur (auth)
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return errorResult("session_requise", 401, baseResult(user?.id ?? "", "", "", "director" as SchoolRole));
  }

  // 2. Récupérer rôle plateforme (DEV) et membership scolaire
  const [platformRoleResult, membershipResult] = await Promise.all([
    supabase
      .from("app_user_roles")
      .select("role, is_active")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("school_memberships")
      .select("school_id, role, status")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const { data: platformRole, error: platformRoleError } = platformRoleResult;
  const { data: membership, error: membershipError } = membershipResult;

  if (platformRoleError) {
    return errorResult("role_indisponible", 403, baseResult(user.id, "", "", "director" as SchoolRole));
  }

  const isPlatformDev = platformRole?.role === "dev" && platformRole?.is_active === true;

  // DEV plateforme : accès spécial (bypass tenant + modules)
  if (isPlatformDev && allowPlatformDev) {
    return {
      ok: true,
      userId: user.id,
      schoolId: "",
      schoolSlug: "",
      userRole: "dev" as SchoolRole,
      subscription: {
        status: "active",
        planCode: "enterprise",
        currentPeriodEnd: null,
        trialEnd: null,
        gracePeriodDays: 0,
        gracePeriodEndsAt: null,
        isInGracePeriod: false,
        isActive: true,
        hasAccessToModule: true,
      },
      entitlements: null,
      activeModules: ["core", "academic", "finance", "admin", "communication", "admissions"],
      permissions: {
        capabilities: [],
        canAccessModule: true,
      },
    };
  }

  // 3. Vérifier membership scolaire actif
  if (membershipError || !membership || membership.status !== "active") {
    return errorResult("membreship_requise", 403, baseResult(user.id, "", "", "director" as SchoolRole));
  }

  const userRole = membership.role as SchoolRole;
  if (!["director", "admin", "accountant", "registrar", "teacher", "admissions"].includes(userRole)) {
    return errorResult("role_invalide", 403, baseResult(user.id, membership.school_id, "", userRole));
  }

  // 4. Vérifier que l'école est active
  const { data: school, error: schoolError } = await supabase
    .from("schools")
    .select("id, name, slug, status")
    .eq("id", membership.school_id)
    .maybeSingle();

  if (schoolError || !school || school.status !== "active") {
    return errorResult("etablissement_inactif", 403, baseResult(user.id, membership.school_id, "", userRole));
  }

  // 5. Récupérer abonnement et entitlements
  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select("plan_id, status, current_period_end, trial_end, grace_period_days, last_payment_at")
    .eq("school_id", school.id)
    .maybeSingle();

  if (subError) {
    return errorResult("abonnement_indisponible", 403, baseResult(user.id, school.id, school.slug, userRole));
  }

  // Récupérer entitlements précalculés
  const { data: entitlements, error: entError } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", school.id)
    .maybeSingle();

  if (entError) {
    return errorResult("entitlements_indisponibles", 403, baseResult(user.id, school.id, school.slug, userRole));
  }

  // 6. Calculer l'état d'abonnement détaillé
  const subscriptionStatus = calculateSubscriptionStatus(subscription);
  const activeModules = entitlements?.active_modules as ModuleCode[] ?? ["core"];

  // 7. Vérifier l'accès au module requis
  let hasModuleAccess = true;
  if (!skipModuleCheck && requiredModule !== "core") {
    if (!entitlements) {
      hasModuleAccess = false;
    } else {
      const moduleFlags: Record<ModuleCode, keyof SchoolEntitlements> = {
        core: "can_use_module_admin",
        academic: "can_use_module_academic",
        finance: "can_use_module_finance",
        admin: "can_use_module_admin",
        communication: "can_use_module_communication",
        admissions: "can_use_module_admissions",
      };
      const flag = moduleFlags[requiredModule];
      hasModuleAccess = entitlements[flag] === true;
    }
  }

  // 8. Vérifier la capacité utilisateur (permission fine)
  let hasCapability = true;
  if (requiredCapability) {
    hasCapability = roleCanAccess(userRole, requiredCapability);
  }

  // 9. Déterminer le résultat final
  const isActiveSubscription = subscriptionStatus.isActive || (allowGracePeriod && subscriptionStatus.isInGracePeriod);
  const canAccessModule = hasModuleAccess && hasCapability && isActiveSubscription;

  const result: EntitlementCheckResult = {
    ok: canAccessModule,
    userId: user.id,
    schoolId: school.id,
    schoolSlug: school.slug,
    userRole,
    subscription: {
      status: subscriptionStatus.status,
      planCode: subscriptionStatus.planCode,
      currentPeriodEnd: subscription?.current_period_end ?? null,
      trialEnd: subscription?.trial_end ?? null,
      gracePeriodDays: subscription?.grace_period_days ?? 7,
      gracePeriodEndsAt: subscriptionStatus.gracePeriodEndsAt,
      isInGracePeriod: subscriptionStatus.isInGracePeriod,
      isActive: subscriptionStatus.isActive,
      hasAccessToModule: canAccessModule,
    },
    entitlements: entitlements ? mapEntitlements(entitlements) : null,
    activeModules,
    permissions: {
      capabilities: getCapabilitiesForRole(userRole),
      canAccessModule,
    },
    ...(canAccessModule ? {} : { error: getErrorMessage(hasModuleAccess, hasCapability, isActiveSubscription, subscriptionStatus), status: getErrorStatus(hasModuleAccess, isActiveSubscription) }),
  };

  return result;
}

/**
 * Calcule l'état détaillé de l'abonnement à partir de l'enregistrement brut.
 */
function calculateSubscriptionStatus(subscription: {
  plan_id: string | null;
  status: string;
  current_period_end: string;
  trial_end: string | null;
  grace_period_days: number;
  last_payment_at: string | null;
} | null): {
  status: SubscriptionStatus;
  planCode: string | null;
  isActive: boolean;
  isInGracePeriod: boolean;
  gracePeriodEndsAt: string | null;
} {
  const now = new Date();

  if (!subscription) {
    return {
      status: "expired",
      planCode: null,
      isActive: false,
      isInGracePeriod: false,
      gracePeriodEndsAt: null,
    };
  }

  const periodEnd = new Date(subscription.current_period_end);
  const trialEnd = subscription.trial_end ? new Date(subscription.trial_end) : null;
  const gracePeriodDays = subscription.grace_period_days ?? 7;
  const gracePeriodEndsAt = new Date(periodEnd.getTime() + gracePeriodDays * 24 * 60 * 60 * 1000);
  const isInGracePeriod = now > periodEnd && now <= gracePeriodEndsAt;

  let status: SubscriptionStatus = subscription.status as SubscriptionStatus;

  // Déduire le statut réel basé sur les dates
  if (trialEnd && now < trialEnd) {
    status = "trial";
  } else if (now <= periodEnd) {
    status = "active";
  } else if (isInGracePeriod) {
    status = "grace_period";
  } else if (status === "past_due") {
    status = "past_due";
  } else if (status === "suspended") {
    status = "suspended";
  } else if (status === "cancelled") {
    status = "cancelled";
  } else {
    status = "expired";
  }

  const planCode = subscription.plan_id ? "starter" : null; // Sera résolu par join si nécessaire

  return {
    status,
    planCode,
    isActive: status === "active" || status === "trial",
    isInGracePeriod,
    gracePeriodEndsAt: isInGracePeriod ? gracePeriodEndsAt.toISOString() : null,
  };
}

/**
 * Retourne les capacités pour un rôle donné.
 */
function getCapabilitiesForRole(role: SchoolRole): SchoolCapability[] {
  const ROLE_CAPABILITIES: Record<SchoolRole, readonly SchoolCapability[]> = {
    director: ["school_read", "academic_read", "academic_write", "finance_read", "admissions_read", "admissions_write"],
    admin: ["school_read", "academic_read", "academic_write", "finance_read", "admissions_read", "admissions_write"],
    accountant: ["school_read", "finance_read", "finance_write", "student_finance_read"],
    registrar: ["school_read", "academic_read", "academic_write"],
    teacher: ["school_read", "teacher_workspace"],
    admissions: ["school_read", "admissions_read", "admissions_write"],
  };
  return [...(ROLE_CAPABILITIES[role] ?? [])];
}

/**
 * Mappe l'enregistrement SQL vers l'interface TypeScript.
 */
function mapEntitlements(e: Record<string, unknown>): SchoolEntitlements {
  const activeModules = (e.active_modules as string[]) ?? [];
  return {
    school_id: e.school_id as string,
    plan_id: e.plan_id as string | null,
    subscription_status: e.subscription_status as string | null,
    active_modules: activeModules as ModuleCode[],
    max_users: e.max_users as number,
    max_students: e.max_students as number,
    max_storage_gb: e.max_storage_gb as number,
    can_use_module_academic: e.can_use_module_academic as boolean,
    can_use_module_finance: e.can_use_module_finance as boolean,
    can_use_module_admin: e.can_use_module_admin as boolean,
    can_use_module_communication: e.can_use_module_communication as boolean,
    can_use_module_admissions: activeModules.includes("admissions"),
  };
}

/**
 * Crée un résultat de base pour les erreurs précoces.
 */
function baseResult(userId: string, schoolId: string, schoolSlug: string, userRole: SchoolRole) {
  return {
    ok: false,
    userId,
    schoolId,
    schoolSlug,
    userRole,
    subscription: {
      status: "expired" as SubscriptionStatus,
      planCode: null,
      currentPeriodEnd: null,
      trialEnd: null,
      gracePeriodDays: 7,
      gracePeriodEndsAt: null,
      isInGracePeriod: false,
      isActive: false,
      hasAccessToModule: false,
    },
    entitlements: null,
    activeModules: ["core"] as ModuleCode[],
    permissions: { capabilities: [], canAccessModule: false },
  };
}

/**
 * Crée un résultat d'erreur standardisé.
 */
function errorResult(error: string, status: 401 | 403 | 400, base: ReturnType<typeof baseResult>) {
  return {
    ...base,
    error,
    status,
  };
}

/**
 * Génère un message d'erreur explicite selon la cause.
 */
function getErrorMessage(
  hasModuleAccess: boolean,
  hasCapability: boolean,
  isActiveSubscription: boolean,
  subscriptionStatus: ReturnType<typeof calculateSubscriptionStatus>
): string {
  if (!isActiveSubscription) {
    switch (subscriptionStatus.status) {
      case "trial": return "essai_expire";
      case "past_due": return "paiement_en_retard";
      case "grace_period": return "periode_grace";
      case "suspended": return "abonnements_suspendu";
      case "cancelled": return "abonnements_annule";
      case "expired": return "abonnements_expire";
      default: return "abonnements_inactif";
    }
  }
  if (!hasModuleAccess) return "module_non_inclus";
  if (!hasCapability) return "permission_insuffisante";
  return "acces_refuse";
}

/**
 * Détermine le code de statut HTTP selon la cause.
 */
function getErrorStatus(hasModuleAccess: boolean, isActiveSubscription: boolean): 401 | 403 {
  if (!isActiveSubscription) return 403; // Subscription issue = forbidden
  if (!hasModuleAccess) return 403; // Module not in plan = forbidden
  return 403; // Permission issue = forbidden
}

/**
 * Helper pour les middlewares/API : vérifie et renvoie erreur 4xx si non autorisé.
 */
export async function requireEntitlements(
  accessToken: string,
  options: CheckEntitlementsOptions
): Promise<EntitlementCheckResult & { ok: true }> {
  const result = await checkEntitlements(accessToken, options);
  if (!result.ok) {
    throw new EntitlementError(result.error ?? "acces_refuse", result.status ?? 403, result);
  }
  return result as EntitlementCheckResult & { ok: true };
}

/**
 * Erreur d'entitlement pour propagation contrôlée.
 */
export class EntitlementError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details: EntitlementCheckResult
  ) {
    super(message);
    this.name = "EntitlementError";
  }
}

/**
 * Vérifie rapidement si un module est accessible (pour UI/menus).
 * Version allégée sans vérification de permission fine.
 */
export async function checkModuleAccessQuick(
  accessToken: string,
  moduleCode: ModuleCode
): Promise<{ hasAccess: boolean; error?: string }> {
  const result = await checkEntitlements(accessToken, {
    requiredModule: moduleCode,
    skipModuleCheck: false,
    requiredCapability: undefined,
  });
  return { hasAccess: result.ok, error: result.error };
}
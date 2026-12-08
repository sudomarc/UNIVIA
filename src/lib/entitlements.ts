import { createServerSupabase } from "@/lib/auth";
import { ModuleCode, PlanCode, SchoolEntitlements } from "@/lib/entitlements-catalog";
import { SchoolAccess } from "@/lib/school-access";

/**
 * Vérifie si une école a accès à un module donné.
 * Utilise les entitlements précalculés (table `school_entitlements`).
 */
export async function checkSchoolModuleAccess(
  accessToken: string,
  moduleCode: ModuleCode
): Promise<{
  hasAccess: boolean;
  entitlements: SchoolEntitlements | null;
  error?: string;
}> {
  const supabase = createServerSupabase(accessToken);

  // Récupérer l'école courante via la session
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { hasAccess: false, entitlements: null, error: "session_requise" };
  }

  // Chercher membership actif
  const { data: membership, error: membershipError } = await supabase
    .from("school_memberships")
    .select("school_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError || !membership) {
    return { hasAccess: false, entitlements: null, error: "membreship_requise" };
  }

  // Récupérer entitlements
  const { data: entitlements, error: entError } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", membership.school_id)
    .maybeSingle();

  if (entError) {
    return { hasAccess: false, entitlements: null, error: "entitlements_indisponibles" };
  }

  if (!entitlements) {
    // Pas d'entitlements = pas d'abonnement actif = core seulement
    const hasAccess = moduleCode === "core";
    return {
      hasAccess,
      entitlements: {
        school_id: membership.school_id,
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
      },
      error: hasAccess ? undefined : "module_non_inclus",
    };
  }

  // Mapper moduleCode vers flag entitlements
  const moduleFlags: Record<ModuleCode, keyof SchoolEntitlements> = {
    core: "can_use_module_admin", // core always accessible if has membership
    academic: "can_use_module_academic",
    finance: "can_use_module_finance",
    admin: "can_use_module_admin",
    communication: "can_use_module_communication",
    admissions: "can_use_module_admissions",
  };

  // Core est toujours accessible si membership valide
  if (moduleCode === "core") {
    return {
      hasAccess: true,
      entitlements: mapEntitlements(entitlements),
    };
  }

  const flag = moduleFlags[moduleCode];
  const hasAccess = entitlements[flag] === true;

  return {
    hasAccess,
    entitlements: mapEntitlements(entitlements),
    error: hasAccess ? undefined : "module_non_inclus",
  };
}

/**
 * Vérifie l'accès à un module en utilisant un objet SchoolAccess déjà résolu.
 * Évite les requêtes redondantes à la base de données.
 */
export async function checkModuleAccessFromSchoolAccess(
  access: SchoolAccess,
  moduleCode: ModuleCode
): Promise<{
  hasAccess: boolean;
  entitlements: SchoolEntitlements | null;
  error?: string;
}> {
  const supabase = access.supabase;

  // Récupérer entitlements pour l'école
  const { data: entitlements, error: entError } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", access.school.id)
    .maybeSingle();

  if (entError) {
    return { hasAccess: false, entitlements: null, error: "entitlements_indisponibles" };
  }

  if (!entitlements) {
    // Pas d'entitlements = pas d'abonnement actif = core seulement
    const hasAccess = moduleCode === "core";
    return {
      hasAccess,
      entitlements: {
        school_id: access.school.id,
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
      },
      error: hasAccess ? undefined : "module_non_inclus",
    };
  }

  // Mapper moduleCode vers flag entitlements
  const moduleFlags: Record<ModuleCode, keyof SchoolEntitlements> = {
    core: "can_use_module_admin", // core always accessible if has membership
    academic: "can_use_module_academic",
    finance: "can_use_module_finance",
    admin: "can_use_module_admin",
    communication: "can_use_module_communication",
    admissions: "can_use_module_admissions",
  };

  // Core est toujours accessible si membership valide
  if (moduleCode === "core") {
    return {
      hasAccess: true,
      entitlements: mapEntitlements(entitlements),
    };
  }

  const flag = moduleFlags[moduleCode];
  const hasAccess = entitlements[flag] === true;

  return {
    hasAccess,
    entitlements: mapEntitlements(entitlements),
    error: hasAccess ? undefined : "module_non_inclus",
  };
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
 * Récupère les entitlements complets d'une école (pour dashboard Super Admin).
 */
export async function getSchoolEntitlements(
  accessToken: string,
  schoolId: string
): Promise<SchoolEntitlements | null> {
  const supabase = createServerSupabase(accessToken);

  const { data, error } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", schoolId)
    .maybeSingle();

  if (error || !data) return null;

  return mapEntitlements(data);
}

/**
 * Vérifie si une école a un abonnement actif (pour middleware/API).
 * Retourne un union discriminé pour TypeScript.
 */
export async function requireActiveSubscription(
  accessToken: string
): Promise<
  | { ok: true; schoolId: string; planCode: PlanCode }
  | { ok: false; error: string }
> {
  const supabase = createServerSupabase(accessToken);

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { ok: false, error: "session_requise" };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("school_memberships")
    .select("school_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError || !membership) {
    return { ok: false, error: "membreship_requise" };
  }

  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select("plan_id, status, current_period_end")
    .eq("school_id", membership.school_id)
    .eq("status", "active")
    .gt("current_period_end", new Date().toISOString())
    .maybeSingle();

  if (subError) {
    return { ok: false, error: "abonnement_indisponible" };
  }

  if (!subscription) {
    return { ok: false, error: "abonnement_inactif_ou_expire" };
  }

  // Récupérer code plan
  const { data: plan } = await supabase
    .from("plans")
    .select("code")
    .eq("id", subscription.plan_id)
    .maybeSingle();

  return {
    ok: true,
    schoolId: membership.school_id,
    planCode: (plan?.code as PlanCode) ?? "starter",
  };
}

/**
 * Middleware helper : vérifie accès module + abonnement actif.
 * Renvoie erreur 403 si non autorisé.
 */
export async function requireModuleAccess(
  accessToken: string,
  moduleCode: ModuleCode
): Promise<{
  ok: true;
  schoolId: string;
  entitlements: SchoolEntitlements;
} | {
  ok: false;
  status: 401 | 403;
  error: string;
}> {
  const subscriptionCheck = await requireActiveSubscription(accessToken);
  if (!subscriptionCheck.ok) {
    return { ok: false, status: 401, error: subscriptionCheck.error };
  }

  const moduleCheck = await checkSchoolModuleAccess(accessToken, moduleCode);
  if (!moduleCheck.hasAccess) {
    return { ok: false, status: 403, error: moduleCheck.error ?? "module_non_inclus" };
  }

  if (!subscriptionCheck.schoolId) {
    return { ok: false, status: 401, error: "school_id_manquant" };
  }
  return {
    ok: true,
    schoolId: subscriptionCheck.schoolId,
    entitlements: moduleCheck.entitlements!,
  };
}

/**
 * Vérifie l'abonnement actif + accès module à partir d'un SchoolAccess déjà résolu.
 * Version optimisée pour les routes API qui ont déjà appelé resolveSchoolAccess.
 */
export async function requireModuleAccessFromSchoolAccess(
  access: SchoolAccess,
  moduleCode: ModuleCode
): Promise<{
  ok: true;
  schoolId: string;
  entitlements: SchoolEntitlements;
} | {
  ok: false;
  status: 401 | 403;
  error: string;
}> {
  const supabase = access.supabase;

  // Vérifier l'abonnement actif
  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select("plan_id, status, current_period_end")
    .eq("school_id", access.school.id)
    .eq("status", "active")
    .gt("current_period_end", new Date().toISOString())
    .maybeSingle();

  if (subError) {
    return { ok: false, status: 401, error: "abonnement_indisponible" };
  }

  if (!subscription) {
    // Pas d'abonnement actif : seul core est accessible
    if (moduleCode !== "core") {
      return { ok: false, status: 403, error: "abonnement_inactif_ou_expire" };
    }
  }

  // Vérifier l'accès au module
  const moduleCheck = await checkModuleAccessFromSchoolAccess(access, moduleCode);
  if (!moduleCheck.hasAccess) {
    return { ok: false, status: 403, error: moduleCheck.error ?? "module_non_inclus" };
  }

  return {
    ok: true,
    schoolId: access.school.id,
    entitlements: moduleCheck.entitlements!,
  };
}

/**
 * Mappe un chemin API vers le module requis.
 * Utilisé pour appliquer les contrôles d'entitlement de façon cohérente.
 * Re-exporté depuis entitlements-routes.ts pour éviter les problèmes de "use server".
 */
export { ROUTE_MODULE_MAP } from "@/lib/entitlements-routes";


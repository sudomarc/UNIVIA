import {
  EntitlementError,
  requireModuleAccess,
  type EntitlementsResult,
  type RequireModuleAccessOptions,
} from "@/lib/entitlements";
import { getSchoolCapabilities } from "@/lib/school-permissions";
import type { ModuleCode } from "@/lib/entitlements-catalog";
import type { SchoolCapability } from "@/lib/school-permissions";
import { calculateSubscriptionStatus } from "@/lib/entitlement-rules";

export { EntitlementError, requireModuleAccess };
export type { EntitlementsResult, RequireModuleAccessOptions };
export type CheckEntitlementsOptions = RequireModuleAccessOptions;

export type EntitlementCheckResult =
  | (EntitlementsResult & {
      permissions: { capabilities: readonly SchoolCapability[]; canAccessModule: true };
    })
  | {
      ok: false;
      status: 401 | 403 | 503;
      error: string;
      details: Record<string, unknown>;
    };

export async function checkEntitlements(
  accessToken: string,
  options: CheckEntitlementsOptions
): Promise<EntitlementCheckResult> {
  try {
    const result = await requireModuleAccess(accessToken, {
      ...options,
      allowGracePeriod: options.allowGracePeriod !== false,
    });
    return {
      ...result,
      permissions: {
        capabilities: result.userRole === "dev" ? [] : getSchoolCapabilities(result.userRole),
        canAccessModule: true,
      },
    };
  } catch (error) {
    if (error instanceof EntitlementError) {
      return {
        ok: false,
        status: error.status as 401 | 403 | 503,
        error: error.message,
        details: error.details,
      };
    }
    return {
      ok: false,
      status: 503,
      error: "verification_entitlements_echouee",
      details: {},
    };
  }
}

export async function requireEntitlements(
  accessToken: string,
  options: CheckEntitlementsOptions
): Promise<EntitlementsResult> {
  return requireModuleAccess(accessToken, {
    ...options,
    allowGracePeriod: options.allowGracePeriod !== false,
  });
}

export function checkModuleAccessQuick(
  activeModules: readonly ModuleCode[],
  moduleCode: ModuleCode
): boolean {
  return activeModules.includes(moduleCode);
}

export { calculateSubscriptionStatus };

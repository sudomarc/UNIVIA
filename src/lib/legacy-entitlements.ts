import { NextResponse } from "next/server";
import { EntitlementError, requireModuleAccess } from "@/lib/entitlements";
import type { ModuleCode } from "@/lib/entitlements-catalog";
import type { SchoolCapability } from "@/lib/school-permissions";

type LegacyAdminAuth = {
  user: { schoolId?: string | null };
  session?: { access_token?: string | null } | null;
};

/**
 * Adapter for older global /api routes still using requireAdmin.
 * requireAdmin remains the role gate; this adds the server-resolved tenant,
 * capability and plan-module/subscription checks.
 */
export async function requireLegacyModuleAccess(
  _request: Request,
  auth: LegacyAdminAuth,
  fallbackAccessToken: string | null | undefined,
  requiredModule: ModuleCode,
  requiredCapability?: SchoolCapability,
  allowSuspendedForCoreOperations = false
): Promise<NextResponse | null> {
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  try {
    await requireModuleAccess(auth.session?.access_token ?? fallbackAccessToken ?? "", {
      requiredModule,
      ...(requiredCapability ? { requiredCapability } : {}),
      expectedSchoolId: schoolId,
      allowGracePeriod: true,
      allowSuspendedForCoreOperations,
    });
    return null;
  } catch (error) {
    if (error instanceof EntitlementError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "verification_entitlements_echouee" },
      { status: 503 }
    );
  }
}

import { NextResponse } from "next/server";
import { REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { EntitlementError, requireModuleAccess, type EntitlementsResult } from "@/lib/entitlements";
import { capabilityToModule } from "@/lib/entitlement-rules";
import type { ModuleCode } from "@/lib/entitlements-catalog";
import type { SchoolCapability } from "@/lib/school-permissions";

type RequestLike = {
  method?: string;
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
};

export type SchoolAccessWithEntitlements =
  | { ok: true; access: SchoolAccess; entitlements: EntitlementsResult }
  | { ok: false; status: number; error: string };

const SCHOOL_CAPABILITIES = new Set<SchoolCapability>([
  "school_read",
  "academic_read",
  "academic_write",
  "finance_read",
  "finance_write",
  "student_finance_read",
  "teacher_workspace",
  "admissions_read",
  "admissions_write",
]);

export async function resolveSchoolAccessWithEntitlements(
  request: RequestLike,
  slug: string,
  requiredAccess: SchoolCapability | ModuleCode,
  refreshToken?: string | null,
  allowSuspendedForCoreOperations = false
): Promise<SchoolAccessWithEntitlements> {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    return { ok: false, status: 401, error: "session_requise" };
  }

  const resolved = await resolveSchoolAccess(
    accessToken,
    slug,
    refreshToken ?? request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!resolved.ok) return resolved;

  const requiredCapability = SCHOOL_CAPABILITIES.has(requiredAccess as SchoolCapability)
    ? (requiredAccess as SchoolCapability)
    : undefined;
  const requiredModule = requiredCapability
    ? capabilityToModule(requiredCapability)
    : (requiredAccess as ModuleCode);

  try {
    const result = await requireModuleAccess(
      resolved.access.session?.access_token ?? accessToken,
      {
        requiredModule,
        ...(requiredCapability ? { requiredCapability } : {}),
        expectedSchoolId: resolved.access.school.id,
        allowGracePeriod: true,
        allowSuspendedForCoreOperations,
      }
    );
    return { ok: true, access: resolved.access, entitlements: result };
  } catch (error) {
    if (error instanceof EntitlementError) {
      return { ok: false, status: error.status, error: error.message };
    }
    return { ok: false, status: 503, error: "verification_entitlements_echouee" };
  }
}

export function createEntitlementErrorResponse(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

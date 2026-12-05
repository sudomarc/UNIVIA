"use server";

import { requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess, SchoolCapability, SchoolRole } from "@/lib/school-permissions";
import { checkEntitlements, type EntitlementCheckResult } from "@/lib/entitlements-guard";
import { ModuleCode } from "@/lib/entitlements-catalog";

/**
 * Maps a SchoolCapability to the required ModuleCode for entitlements check.
 * Core capabilities (school_read) don't require a specific module.
 */
export function capabilityToModule(capability: SchoolCapability): ModuleCode | null {
  switch (capability) {
    case "academic_read":
    case "academic_write":
      return "academic";
    case "finance_read":
    case "finance_write":
    case "student_finance_read":
      return "finance";
    case "admissions_read":
    case "admissions_write":
      return "admissions";
    case "teacher_workspace":
      return "academic"; // Teachers need academic module for their workspace
    case "school_read":
      return null; // Core capability, always available with active membership
    default:
      return null;
  }
}

/**
 * Result of combined school access + entitlements check.
 */
export interface SchoolAccessWithEntitlements {
  ok: boolean;
  access?: {
    school: { id: string; slug: string; name: string };
    role: SchoolRole;
    supabase: ReturnType<typeof import("@/lib/auth").createServerSupabase>;
    session?: unknown;
  };
  entitlements?: EntitlementCheckResult;
  error?: string;
  status?: number;
}

/**
 * Type for Next.js request that has headers and cookies.
 */
type NextRequestLike = {
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
};

/**
 * Resolves school access AND checks entitlements in one call.
 * This enforces ADR-0002: both permission (role capability) AND entitlement (module subscription) required.
 */
export async function resolveSchoolAccessWithEntitlements(
  request: NextRequestLike,
  slug: string,
  requiredCapability: SchoolCapability,
  refreshToken?: string
): Promise<SchoolAccessWithEntitlements> {
  const accessToken = requestAccessToken(request);

  if (!accessToken) {
    return { ok: false, error: "session_requise", status: 401 };
  }

  // 1. Resolve school access (validates auth, membership, tenant match)
  const auth = await resolveSchoolAccess(accessToken, slug, refreshToken);
  if (!auth.ok) {
    return { ok: false, error: auth.error, status: auth.status };
  }

  const { access } = auth;

  // 2. Check role capability (permission)
  if (!roleCanAccess(access.role, requiredCapability)) {
    return { ok: false, error: "permission_insuffisante", status: 403 };
  }

  // 3. Check entitlement (module subscription) - skip for core capabilities
  const requiredModule = capabilityToModule(requiredCapability);
  if (requiredModule) {
    const entitlements = await checkEntitlements(accessToken, {
      requiredModule,
      requiredCapability,
    });

    if (!entitlements.ok) {
      return {
        ok: false,
        error: entitlements.error ?? "module_non_inclus",
        status: entitlements.status ?? 403,
        entitlements,
      };
    }

    return { ok: true, access, entitlements };
  }

  // For core capabilities (school_read), only check permissions
  return { ok: true, access };
}

/**
 * Creates a standardized error response for entitlement failures.
 */
export function createEntitlementErrorResponse(error: string, status: number, details?: unknown): Response {
  return new Response(
    JSON.stringify({ error, details }),
    { status, headers: { "Content-Type": "application/json" } }
  );
}
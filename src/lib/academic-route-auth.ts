import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { roleCanAccess, type SchoolCapability } from "@/lib/school-permissions";
import { EntitlementError, requireModuleAccess } from "@/lib/entitlements";
import type { ModuleCode } from "@/lib/entitlements-catalog";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Roles that work inside a school's pedagogical workspace. */
export const PEDAGOGICAL_ROLES = ["director", "admin", "registrar", "teacher"] as const;

export type AcademicAuthorization =
  | { ok: true; access: SchoolAccess }
  | { ok: false; response: NextResponse };

/**
 * Resolve the tenant session and enforce the access rule for an academic route.
 *
 * `ROLE_CAPABILITIES.teacher` deliberately holds no `academic_read` /
 * `academic_write`: those capabilities mean "may change the academic
 * administration". A teacher is nevertheless a first-class actor of the
 * pedagogical workspace — they enter the grades of the components they are
 * assigned to — so a route that needs them goes through
 * `authorizeAcademicRequestAny` with `teacher_workspace`, the capability the
 * teacher does hold. Write surfaces (results, publication) must never add it.
 */
export async function authorizeAcademicRequest(
  request: NextRequest,
  slug: string,
  capability: SchoolCapability = "academic_read",
  requiredModule: ModuleCode = "academic"
): Promise<AcademicAuthorization> {
  return authorizeAcademicRequestAny(request, slug, [capability], requiredModule);
}

/**
 * Same contract as `authorizeAcademicRequest`, but accepting any one of several
 * capabilities. Needed where a workflow legitimately spans two capability
 * families (for example grade entry, open to academic staff and to teachers
 * through their own workspace capability).
 */
export async function authorizeAcademicRequestAny(
  request: NextRequest,
  slug: string,
  capabilities: readonly SchoolCapability[],
  requiredModule: ModuleCode = "academic"
): Promise<AcademicAuthorization> {
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  const canAccessAnyCapability = capabilities.some((capability) => roleCanAccess(auth.access.role, capability));
  if (!canAccessAnyCapability) {
    return { ok: false, response: NextResponse.json({ error: "permission_academique_requise" }, { status: 403 }) };
  }
  const requiredCapability = capabilities.find((capability) =>
    roleCanAccess(auth.access.role, capability)
  );
  if (!requiredCapability) {
    return { ok: false, response: NextResponse.json({ error: "permission_academique_requise" }, { status: 403 }) };
  }

  try {
    await requireModuleAccess(auth.access.session?.access_token ?? requestAccessToken(request) ?? "", {
      requiredModule,
      requiredCapability,
      expectedSchoolId: auth.access.school.id,
      allowGracePeriod: true,
    });
  } catch (error) {
    if (error instanceof EntitlementError) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: error.message, details: error.details },
          { status: error.status }
        ),
      };
    }
    return {
      ok: false,
      response: NextResponse.json({ error: "verification_entitlements_echouee" }, { status: 503 }),
    };
  }

  return { ok: true, access: auth.access };
}

export function tenantJson(access: SchoolAccess, body: unknown, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(body, init);
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function readObjectBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return payload as Record<string, unknown>;
}

export function textValue(value: unknown, max = 160): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

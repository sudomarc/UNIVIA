import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { roleCanAccess, type SchoolCapability } from "@/lib/school-permissions";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type AcademicAuthorization =
  | { ok: true; access: SchoolAccess }
  | { ok: false; response: NextResponse };

/**
 * Resolve the tenant session and enforce one school capability. Routes never
 * trust a school id from the request body: the tenant always comes from the
 * authenticated membership, and every affected row is re-checked against it.
 */
export async function authorizeAcademicRequest(
  request: NextRequest,
  slug: string,
  capability: SchoolCapability = "academic_read"
): Promise<AcademicAuthorization> {
  return authorizeAcademicRequestAny(request, slug, [capability]);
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
  capabilities: readonly SchoolCapability[]
): Promise<AcademicAuthorization> {
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!capabilities.some((capability) => roleCanAccess(auth.access.role, capability))) {
    return { ok: false, response: NextResponse.json({ error: "permission_academique_requise" }, { status: 403 }) };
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

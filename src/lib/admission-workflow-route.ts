import type { NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  tenantJson,
} from "@/lib/academic-route-auth";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import type { SchoolAccess } from "@/lib/school-access";

export type WorkflowRouteContext = { params: Promise<{ slug: string }> };
export type WorkflowAuth =
  | { ok: true; access: SchoolAccess }
  | { ok: false; response: Response };

export async function authorizeAdmissionWorkflowRequest(
  request: NextRequest,
  slug: string,
): Promise<WorkflowAuth> {
  const auth = await authorizeAcademicRequestAny(request, slug, ["admissions_write"]);
  if (!auth.ok) return auth;

  const entitlement = await requireModuleAccessFromSchoolAccess(auth.access, "admissions");
  if (!entitlement.ok) {
    return {
      ok: false,
      response: tenantJson(auth.access, { error: entitlement.error }, { status: entitlement.status }),
    };
  }
  return { ok: true, access: auth.access };
}

export function isWorkflowTableMissing(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204";
}

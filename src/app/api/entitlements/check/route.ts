import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { checkSchoolModuleAccess } from "@/lib/entitlements";
import { ModuleCode } from "@/lib/entitlements-catalog";

const VALID_MODULES = new Set<ModuleCode>([
  "core", "academic", "academic_advanced", "finance", "admin", "communication", "admissions"
]);

/**
 * GET /api/entitlements/check?module=academic — Vérifier accès module pour école courante
 * Utilisé par le middleware et les composants UI pour conditionner l'affichage.
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) return NextResponse.json({ error: "session_requise" }, { status: 401 });

  const moduleParam = request.nextUrl.searchParams.get("module");
  if (!moduleParam || !VALID_MODULES.has(moduleParam as ModuleCode)) {
    return NextResponse.json({ error: "module_invalide" }, { status: 400 });
  }

  const result = await checkSchoolModuleAccess(accessToken, moduleParam as ModuleCode);

  const response = NextResponse.json({
    has_access: result.hasAccess,
    module: moduleParam,
    entitlements: result.entitlements ? {
      plan_id: result.entitlements.plan_id,
      subscription_status: result.entitlements.subscription_status,
      active_modules: result.entitlements.active_modules,
      max_users: result.entitlements.max_users,
      max_students: result.entitlements.max_students,
      max_storage_gb: result.entitlements.max_storage_gb,
    } : null,
  });

  return response;
}

/**
 * POST /api/entitlements/check — Vérifier plusieurs modules à la fois
 */
export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) return NextResponse.json({ error: "session_requise" }, { status: 401 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const modules = Array.isArray(body.modules) ? body.modules : [];

  if (modules.length === 0 || modules.length > 20) {
    return NextResponse.json({ error: "liste_modules_invalide" }, { status: 400 });
  }

  const invalidModules = modules.filter(
    (m): m is ModuleCode => typeof m === "string" && VALID_MODULES.has(m as ModuleCode)
  );
  if (invalidModules.length !== modules.length) {
    return NextResponse.json({ error: "module_invalide", details: modules }, { status: 400 });
  }

  // Vérifier chaque module
  const results = await Promise.all(
    modules.map(async (mod) => {
      const result = await checkSchoolModuleAccess(accessToken, mod);
      return { module: mod, has_access: result.hasAccess };
    })
  );

  return NextResponse.json({ results });
}
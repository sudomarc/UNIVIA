import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ planId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/platform/plans/[planId]/modules — Modules d'un plan
 */
export async function GET(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requirePlatformDev(
    accessToken,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { planId } = await context.params;
  if (!UUID.test(planId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  // Le client porte le JWT DEV vérifié : les grants PostgreSQL sont réservés au
  // rôle `authenticated`, un client anonyme échouerait systématiquement.
  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  const { data: modules, error } = await supabase
    .from("plan_modules")
    .select(`
      module_id, is_included,
      modules ( id, code, name, description, category, is_core, sort_order )
    `)
    .eq("plan_id", planId);

  if (error) return NextResponse.json({ error: "modules_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ modules: modules ?? [] });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

/**
 * POST /api/platform/plans/[planId]/modules — Ajouter un module à un plan
 */
export async function POST(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requirePlatformDev(
    accessToken,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { planId } = await context.params;
  if (!UUID.test(planId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "platform:plans:modules:add" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const moduleId = typeof body.module_id === "string" ? body.module_id : "";
  const isIncluded = body.is_included === true;

  if (!UUID.test(moduleId)) return NextResponse.json({ error: "module_invalide" }, { status: 400 });

  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  // Vérifier que le plan existe
  const { data: plan, error: planError } = await supabase
    .from("plans").select("id").eq("id", planId).maybeSingle();
  if (planError) return NextResponse.json({ error: "plan_indisponible" }, { status: 500 });
  if (!plan) return NextResponse.json({ error: "plan_introuvable" }, { status: 404 });

  // Vérifier que le module existe
  const { data: module, error: moduleError } = await supabase
    .from("modules").select("id").eq("id", moduleId).maybeSingle();
  if (moduleError) return NextResponse.json({ error: "module_indisponible" }, { status: 500 });
  if (!module) return NextResponse.json({ error: "module_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("plan_modules").upsert({
    plan_id: planId,
    module_id: moduleId,
    is_included: isIncluded,
  }).select("*").single();

  if (error) return NextResponse.json({ error: "association_impossible" }, { status: 500 });

  const response = NextResponse.json({ plan_module: data }, { status: 201 });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

/**
 * DELETE /api/platform/plans/[planId]/modules?module_id=xxx — Retirer un module d'un plan
 */
export async function DELETE(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requirePlatformDev(
    accessToken,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { planId } = await context.params;
  if (!UUID.test(planId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const moduleId = request.nextUrl.searchParams.get("module_id");
  if (!moduleId || !UUID.test(moduleId)) {
    return NextResponse.json({ error: "module_id_requis" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  const { error } = await supabase.from("plan_modules")
    .delete()
    .eq("plan_id", planId)
    .eq("module_id", moduleId);

  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ deleted: true });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}
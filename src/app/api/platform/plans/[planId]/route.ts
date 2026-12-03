import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ planId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/platform/plans/[planId] — Détail d'un plan avec modules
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

  // Le client porte le JWT DEV vérifié : les grants PostgreSQL de `plans` sont
  // réservés au rôle `authenticated`, un client anonyme échouerait systématiquement.
  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  const { data: plan, error } = await supabase
    .from("plans")
    .select(`
      id, code, name, description, price_monthly_gnf, price_yearly_gnf,
      max_schools, max_users_per_school, max_students_per_school, max_storage_gb,
      is_active, sort_order, created_at, updated_at,
      plan_modules ( module_id, is_included, modules ( code, name, category, description ) )
    `)
    .eq("id", planId)
    .maybeSingle();

  if (error) return NextResponse.json({ error: "plan_indisponible" }, { status: 500 });
  if (!plan) return NextResponse.json({ error: "plan_introuvable" }, { status: 404 });

  const response = NextResponse.json({ plan });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

/**
 * PATCH /api/platform/plans/[planId] — Modifier un plan
 */
export async function PATCH(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requirePlatformDev(
    accessToken,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { planId } = await context.params;
  if (!UUID.test(planId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "platform:plans:update" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  const changes: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (!validText(body.name, 100)) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name.trim();
  }
  if (body.description !== undefined) {
    changes.description = optionalText(body.description, 500) ?? "";
  }
  if (body.price_monthly_gnf !== undefined) {
    const price = body.price_monthly_gnf;
    if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 0) {
      return NextResponse.json({ error: "prix_mensuel_invalide" }, { status: 400 });
    }
    changes.price_monthly_gnf = price;
  }
  if (body.price_yearly_gnf !== undefined) {
    const price = body.price_yearly_gnf;
    if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 0) {
      return NextResponse.json({ error: "prix_annuel_invalide" }, { status: 400 });
    }
    changes.price_yearly_gnf = price;
  }
  for (const field of ["max_schools", "max_users_per_school", "max_students_per_school", "max_storage_gb"] as const) {
    if (body[field] !== undefined) {
      const value = body[field];
      if (typeof value !== "number" || value < 1) {
        return NextResponse.json({ error: `${field}_invalide` }, { status: 400 });
      }
      changes[field] = value;
    }
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }
  if (body.sort_order !== undefined) {
    const value = body.sort_order;
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
      return NextResponse.json({ error: "sort_order_invalide" }, { status: 400 });
    }
    changes.sort_order = value;
  }

  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  changes.updated_at = new Date().toISOString();

  const { data, error } = await supabase.from("plans").update(changes).eq("id", planId).select("*").single();
  if (error) return NextResponse.json({ error: "modification_plan_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "plan_introuvable" }, { status: 404 });

  const response = NextResponse.json({ plan: data });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

/**
 * DELETE /api/platform/plans/[planId] — Supprimer un plan (si aucun abonnement)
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

  const supabase = createServerSupabase(auth.access.session?.access_token ?? accessToken);

  // Vérifier qu'aucun abonnement n'utilise ce plan
  const { count, error: countError } = await supabase
    .from("school_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("plan_id", planId);
  if (countError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (count && count > 0) {
    return NextResponse.json({ error: "plan_utilise_par_abonnements" }, { status: 409 });
  }

  const { error } = await supabase.from("plans").delete().eq("id", planId);
  if (error) return NextResponse.json({ error: "suppression_plan_impossible" }, { status: 500 });

  const response = NextResponse.json({ deleted: true });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  return validText(value, max) ? value.trim() : undefined;
}
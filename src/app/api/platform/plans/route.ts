import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { applyRateLimit } from "@/lib/rate-limit";

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  return validText(value, max) ? value.trim() : undefined;
}

/**
 * GET /api/platform/plans — Liste tous les plans (Super Admin)
 */
export async function GET(request: NextRequest) {
  const auth = await requirePlatformDev(
    requestAccessToken(request),
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "platform:plans" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Platform DEV utilise service_role via createServerSupabase sans token (utilise SUPABASE_SERVICE_ROLE_KEY)
  const supabase = createServerSupabase();

  const { data: plans, error: plansError } = await supabase
    .from("plans")
    .select(`
      id, code, name, description, price_monthly_gnf, price_yearly_gnf,
      max_schools, max_users_per_school, max_students_per_school, max_storage_gb,
      is_active, sort_order, created_at, updated_at,
      plan_modules ( module_id, is_included, modules ( code, name, category ) )
    `)
    .order("sort_order");

  if (plansError) return NextResponse.json({ error: "plans_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ plans: plans ?? [] });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

/**
 * POST /api/platform/plans — Créer un plan (Super Admin)
 */
export async function POST(request: NextRequest) {
  const auth = await requirePlatformDev(
    requestAccessToken(request),
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "platform:plans:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const code = validText(body.code, 32) ? body.code.trim().toLowerCase() : "";
  const name = validText(body.name, 100) ? body.name.trim() : "";
  const description = optionalText(body.description, 500) ?? "";
  const priceMonthly = parseOptionalPrice(body.price_monthly_gnf);
  const priceYearly = parseOptionalPrice(body.price_yearly_gnf);
  const maxSchools = body.max_schools;
  const maxUsers = body.max_users_per_school;
  const maxStudents = body.max_students_per_school;
  const maxStorage = body.max_storage_gb;

  if (!code || !name || !code.match(/^[a-z_]+$/)) {
    return NextResponse.json({ error: "code_plan_invalide" }, { status: 400 });
  }
  if (priceMonthly === undefined) {
    return NextResponse.json({ error: "prix_mensuel_invalide" }, { status: 400 });
  }
  if (priceYearly === undefined) {
    return NextResponse.json({ error: "prix_annuel_invalide" }, { status: 400 });
  }
  if (typeof maxSchools !== "number" || maxSchools < 1) {
    return NextResponse.json({ error: "max_ecoles_invalide" }, { status: 400 });
  }
  if (typeof maxUsers !== "number" || maxUsers < 1) {
    return NextResponse.json({ error: "max_utilisateurs_invalide" }, { status: 400 });
  }
  if (typeof maxStudents !== "number" || maxStudents < 1) {
    return NextResponse.json({ error: "max_eleves_invalide" }, { status: 400 });
  }
  if (typeof maxStorage !== "number" || maxStorage < 1) {
    return NextResponse.json({ error: "max_stockage_invalide" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.access.session?.access_token ?? "");

  const { data, error } = await supabase.from("plans").insert({
    code,
    name,
    description,
    price_monthly_gnf: priceMonthly,
    price_yearly_gnf: priceYearly,
    max_schools: maxSchools,
    max_users_per_school: maxUsers,
    max_students_per_school: maxStudents,
    max_storage_gb: maxStorage,
    is_active: true,
  }).select("*").single();

  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "code_plan_deja_existant" : "creation_plan_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  const response = NextResponse.json({ plan: data }, { status: 201 });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

// Helper import
import { createServerSupabase } from "@/lib/auth";

function parseOptionalPrice(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  return undefined;
}

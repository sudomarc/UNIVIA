import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { schoolInstant } from "@/lib/time";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

async function authorize(request: NextRequest, slug: string) {
  const result = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) return { response: NextResponse.json({ error: result.error }, { status: result.status }) };
  if (result.access.role !== "accountant" && !roleCanAccess(result.access.role, "finance_read")) {
    return { response: NextResponse.json({ error: "permission_comptabilite_requise" }, { status: 403 }) };
  }

  // Vérifier l'entitlement pour le module finance
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(result.access, "finance");
  if (!entitlementCheck.ok) {
    return { response: NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status }) };
  }

  return { access: result.access };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:usage:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const period = params.get("period") ?? schoolInstant().jour.slice(0, 7); // YYYY-MM
  const moduleCode = params.get("module");
  const metric = params.get("metric");
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));

  if (!/^\d{4}-\d{2}$/.test(period)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }

  const periodStart = `${period}-01`;
  const nextMonth = new Date(`${periodStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const periodEnd = nextMonth.toISOString().slice(0, 10);

  const supabase = access.supabase;

  let query = supabase
    .from("school_usage")
    .select("id, module_code, metric_name, value, period_start, period_end, recorded_at", { count: "exact" })
    .eq("school_id", access.school.id)
    .eq("period_start", periodStart)
    .eq("period_end", periodEnd)
    .order("module_code")
    .order("metric_name")
    .range((page - 1) * perPage, page * perPage - 1);

  if (moduleCode) query = query.eq("module_code", moduleCode);
  if (metric) query = query.eq("metric_name", metric);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "usage_indisponible" }, { status: 500 });

  // Also get entitlements for quota context
  const { data: entitlements } = await supabase
    .from("school_entitlements")
    .select("max_users, max_students, max_storage_gb")
    .eq("school_id", access.school.id)
    .maybeSingle();

  const response = NextResponse.json({
    period,
    usage: data ?? [],
    page,
    perPage,
    total: count ?? 0,
    quotas: entitlements ? {
      max_users: entitlements.max_users,
      max_students: entitlements.max_students,
      max_storage_gb: entitlements.max_storage_gb,
    } : null,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  if (!["director", "admin", "accountant"].includes(access.role)) {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:usage:record" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const period = typeof body.period === "string" ? body.period : "";
  const moduleCode = typeof body.module_code === "string" ? body.module_code : "";
  const metricName = typeof body.metric_name === "string" ? body.metric_name : "";
  const value = body.value;

  if (!/^\d{4}-\d{2}$/.test(period) ||
      !moduleCode || !/^[a-z_]+$/.test(moduleCode) ||
      !metricName || !/^[a-z_]+$/.test(metricName) ||
      typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const periodStart = `${period}-01`;
  const nextMonth = new Date(`${periodStart}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const periodEnd = nextMonth.toISOString().slice(0, 10);

  const supabase = access.supabase;

  const { data, error } = await supabase.from("school_usage").upsert({
    school_id: access.school.id,
    module_code: moduleCode,
    metric_name: metricName,
    value,
    period_start: periodStart,
    period_end: periodEnd,
    recorded_at: new Date().toISOString(),
  }, { onConflict: "school_id,module_code,metric_name,period_start" }).select("*").single();

  if (error) return NextResponse.json({ error: "enregistrement_usage_impossible" }, { status: 500 });

  const response = NextResponse.json({ usage: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
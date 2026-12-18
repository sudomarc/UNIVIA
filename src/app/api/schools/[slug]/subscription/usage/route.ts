import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { schoolInstant } from "@/lib/time";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { evaluateQuota } from "@/lib/quotas";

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

  // Mesures serveur sur sources définies (#211) : memberships actives
  // et étudiants non archivés du tenant, jamais déclarés par le tenant.
  const [usersCount, studentsCount] = await Promise.all([
    supabase.from("school_memberships")
      .select("id", { count: "exact", head: true })
      .eq("school_id", access.school.id).eq("status", "active"),
    supabase.from("students")
      .select("id", { count: "exact", head: true })
      .eq("school_id", access.school.id).is("archived_at", null),
  ]);
  const measured = new Map<string, number>();
  if (!usersCount.error && usersCount.count !== null) measured.set("users", usersCount.count);
  if (!studentsCount.error && studentsCount.count !== null) measured.set("students", studentsCount.count);
  for (const row of data ?? []) {
    if (!measured.has(row.metric_name)) measured.set(row.metric_name, row.value);
  }
  const usage = [...measured.entries()].map(([metric_name, value]) => ({
    metric_name,
    value,
    period_start: periodStart,
    period_end: periodEnd,
  }));
  const quotas = entitlements ? {
    max_users: entitlements.max_users,
    max_students: entitlements.max_students,
    max_storage_gb: entitlements.max_storage_gb,
  } : null;
  const evaluations = [
    evaluateQuota("users", measured.get("users") ?? null, quotas?.max_users ?? null),
    evaluateQuota("students", measured.get("students") ?? null, quotas?.max_students ?? null),
    evaluateQuota("storage_gb", measured.get("storage_gb") ?? null, quotas?.max_storage_gb ?? null),
  ];

  const response = NextResponse.json({
    period,
    usage,
    evaluations,
    page,
    perPage,
    total: count ?? 0,
    quotas,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * POST fermé côté tenant (#211) : la consommation est mesurée par la
 * plateforme sur des sources définies, un établissement ne déclare
 * jamais sa propre usage.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  return NextResponse.json(
    { error: "mesure_usage_plateforme_requise" },
    { status: 403 }
  );
}

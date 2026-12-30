import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { schoolInstant } from "@/lib/time";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { measureTenantUsage } from "@/lib/quotas-server";
import { quotaAlertEvent } from "@/lib/notification-emit";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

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

  // Mesures serveur sur sources définies (#211) : utilisateurs,
  // étudiants, stockage (pièces du tenant) et scans de la période.
  // Jamais déclarées par le tenant, aucun blocage inventé.
  const measurement = await measureTenantUsage(supabase, access.school.id, period);
  const measuredNames = new Set(measurement.usage.map((entry) => entry.metric_name));
  const usage = [
    ...measurement.usage.map((entry) => ({
      metric_name: entry.metric_name,
      value: entry.value,
      source: entry.source,
      period_start: periodStart,
      period_end: periodEnd,
    })),
    ...(data ?? [])
      .filter((row) => !measuredNames.has(row.metric_name))
      .map((row) => ({
        metric_name: row.metric_name,
        value: row.value,
        source: "school_usage plateforme",
        period_start: periodStart,
        period_end: periodEnd,
      })),
  ];

  const response = NextResponse.json({
    period,
    usage,
    evaluations: measurement.evaluations,
    alerts: measurement.alerts,
    blocking_policy: "a_decider",
    page,
    perPage,
    total: count ?? 0,
    quotas: measurement.quotas,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * POST — deux cas (#211) :
 * - déclaration d'usage par le tenant : toujours refusée (403), la
 *   consommation est mesurée par la plateforme ;
 * - `{ action: "evaluate_alerts" }` : mesure serveur puis émission
 *   in-app dédupliquée des alertes de seuil aux responsables autorisés
 *   (director/admin du tenant). Avertissement seul : la politique de
 *   blocage reste à décider par Patrick, rien n'est bloqué ni supprimé.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;
  const body = (await request.clone().json().catch(() => ({}))) as {
    action?: unknown;
  };
  if (body.action !== "evaluate_alerts") {
    return NextResponse.json(
      { error: "mesure_usage_plateforme_requise" },
      { status: 403 }
    );
  }
  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:usage:alerts",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const period = schoolInstant().jour.slice(0, 7);
  const measurement = await measureTenantUsage(
    access.supabase,
    access.school.id,
    period
  );
  let outboxInserted = 0;
  let outboxErrors = 0;
  if (measurement.alerts.length > 0) {
    const { data: responsibles } = await access.supabase
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", access.school.id)
      .in("role", ["director", "admin"])
      .eq("status", "active");
    for (const responsible of responsibles ?? []) {
      for (const alert of measurement.alerts) {
        const emitted = await emitNotificationFromServer({
          schoolId: access.school.id,
          schoolSlug: access.school.slug,
          recipientUserId: responsible.user_id as string,
          event: quotaAlertEvent({
            metric: alert.metric,
            state: alert.state,
            period,
            schoolSlug: access.school.slug,
          }),
        });
        if (emitted.ok) outboxInserted += emitted.inserted;
        else outboxErrors += 1;
      }
    }
  }
  const response = NextResponse.json({
    period,
    evaluations: measurement.evaluations,
    alerts: measurement.alerts,
    outbox_inserted: outboxInserted,
    outbox_errors: outboxErrors,
    blocking_applied: false,
    blocking_policy: "a_decider",
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { measureTenantUsage } from "@/lib/quotas-server";
import { schoolInstant } from "@/lib/time";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET — consommation et alertes quota d'un établissement (#211),
 * Super Admin plateforme (rôle dev) uniquement, distinct des rôles
 * scolaires. Mesure serveur tenant-scopée, avertissement seul :
 * politique de blocage à décider par Patrick.
 * Params : school_id (requis), period? (YYYY-MM).
 */
export async function GET(request: NextRequest) {
  const guard = await requirePlatformDev(
    requestAccessToken(request),
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "platform:usage",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const schoolId = request.nextUrl.searchParams.get("school_id") ?? "";
  if (!UUID.test(schoolId)) {
    return NextResponse.json({ error: "etablissement_invalide" }, { status: 400 });
  }
  const period =
    request.nextUrl.searchParams.get("period") ?? schoolInstant().jour.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }
  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
  const { data: school, error } = await admin
    .from("schools")
    .select("id,name,slug")
    .eq("id", schoolId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!school) {
    return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
  }
  const measurement = await measureTenantUsage(admin, school.id, period);
  const response = NextResponse.json(
    {
      school,
      period,
      usage: measurement.usage,
      evaluations: measurement.evaluations,
      alerts: measurement.alerts,
      quotas: measurement.quotas,
      blocking_policy: "a_decider",
    },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
  if (guard.access.session) setSessionCookies(response, guard.access.session);
  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { retryFinanceReminders, runFinanceReminders } from "@/lib/finance-overdue";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/schools/[slug]/accounting/reminders
 * Historique des relances. Réservé à la Comptabilité.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "student_finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:reminders",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const result = await access.supabase
    .from("finance_reminders")
    .select("id,student_id,fee_id,recipient_type,recipient_user_id,recipient_label,channel,reason,result,attempts,amount_gnf,due_date,last_attempt_at,next_attempt_at,error_code,notification_id,created_at")
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (result.error) return NextResponse.json({ error: "relances_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ reminders: result.data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * POST /api/schools/[slug]/accounting/reminders
 * Body : { action: "run", annee_scolaire?, dry_run? }
 *        { action: "retry", ids? }
 *
 * La création et le retry sont réservés à la Comptabilité. Aucune de ces
 * actions ne modifie l'accès aux cours, aux inscriptions, aux présences, aux
 * résultats ou aux documents.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "finance_write")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:reminders:write",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    action?: unknown;
    annee_scolaire?: unknown;
    dry_run?: unknown;
    ids?: unknown;
  };
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "run") {
    const annee = body.annee_scolaire;
    if (annee !== undefined && (typeof annee !== "string" || !/^\d{4}-\d{4}$/.test(annee))) {
      return NextResponse.json({ error: "annee_scolaire_invalide" }, { status: 400 });
    }
    if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") {
      return NextResponse.json({ error: "option_invalide" }, { status: 400 });
    }
    try {
      const result = await runFinanceReminders(access, {
        annee_scolaire: typeof annee === "string" ? annee : undefined,
        dry_run: body.dry_run === true,
      });
      const response = NextResponse.json(result);
      if (access.session) setSessionCookies(response, access.session);
      return response;
    } catch {
      return NextResponse.json({ error: "relances_impossibles" }, { status: 500 });
    }
  }

  if (action === "retry") {
    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id): id is string => typeof id === "string" && UUID.test(id))
      : undefined;
    if (body.ids !== undefined && (!Array.isArray(body.ids) || ids?.length !== body.ids.length)) {
      return NextResponse.json({ error: "identifiants_invalides" }, { status: 400 });
    }
    if (ids && ids.length > 50) {
      return NextResponse.json({ error: "trop_d_identifiants" }, { status: 400 });
    }
    try {
      const result = await retryFinanceReminders(access, { ids });
      const response = NextResponse.json(result);
      if (access.session) setSessionCookies(response, access.session);
      return response;
    } catch {
      return NextResponse.json({ error: "retry_impossible" }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "action_invalide" }, { status: 400 });
}

import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isIsoDate } from "@/lib/dashboard";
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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:invoices:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 20)));
  const status = params.get("status");
  const from = params.get("from");
  const to = params.get("to");
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;

  // Get subscription first
  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select("id")
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (subError) return NextResponse.json({ error: "abonnement_indisponible" }, { status: 500 });
  if (!subscription) return NextResponse.json({ invoices: [], page, perPage, total: 0 });

  let query = supabase
    .from("saas_invoices")
    .select("id, invoice_number, amount_gnf, status, issue_date, due_date, paid_at, paid_amount_gnf, payment_method, payment_reference", { count: "exact" })
    .eq("subscription_id", subscription.id)
    .order("issue_date", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);

  if (status) query = query.eq("status", status);
  if (from) query = query.gte("issue_date", `${from}T00:00:00Z`);
  if (to) query = query.lt("issue_date", `${to}T23:59:59.999Z`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "factures_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ invoices: data ?? [], page, perPage, total: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * POST fermé côté tenant (#212) : l'émission des factures SaaS relève
 * de la plateforme, après validation fiscale. Un établissement ne crée
 * jamais sa propre facture d'abonnement.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  return NextResponse.json(
    { error: "emission_facture_plateforme_requise" },
    { status: 403 }
  );
}

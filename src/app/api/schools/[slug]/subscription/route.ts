import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/subscription — Abonnement de l'école (director, admin, accountant)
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
  if (!["director", "admin", "accountant"].includes(access.role)) {
    return NextResponse.json({ error: "permission_facturation_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const supabase = access.supabase;

  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select(`
      id, plan_id, billing_cycle, status, current_period_start, current_period_end,
      cancelled_at, trial_end, billing_email, billing_name, billing_address,
      last_payment_at, last_payment_amount_gnf,
      plans ( id, code, name, description, price_monthly_gnf, price_yearly_gnf,
             max_users_per_school, max_students_per_school, max_storage_gb )
    `)
    .eq("school_id", access.school.id)
    .maybeSingle();

  if (subError) return NextResponse.json({ error: "abonnement_indisponible" }, { status: 500 });

  // Entitlements actuels
  const { data: entitlements, error: entError } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", access.school.id)
    .maybeSingle();

  if (entError) return NextResponse.json({ error: "entitlements_indisponibles" }, { status: 500 });

  // Factures récentes
  const { data: invoices, error: invoicesError } = await supabase
    .from("saas_invoices")
    .select("id, invoice_number, amount_gnf, status, issue_date, due_date, paid_at")
    .eq("subscription_id", subscription?.id)
    .order("issue_date", { ascending: false })
    .limit(10);

  if (invoicesError) return NextResponse.json({ error: "factures_indisponibles" }, { status: 500 });

  const response = NextResponse.json({
    subscription: subscription ?? null,
    entitlements: entitlements ?? null,
    invoices: invoices ?? [],
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * POST /api/schools/[slug]/subscription — fermé côté tenant (#210).
 *
 * Un établissement ne s'active ni ne se renouvelle lui-même : les
 * transitions d'abonnement relèvent de la plateforme, tracées avec
 * acteur et motif (subscription_events). L'ancien comportement
 * d'auto-activation gratuite est supprimé.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json(
    { error: "transition_abonnement_plateforme_requise" },
    { status: 403 }
  );
}



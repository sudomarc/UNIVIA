import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccessWithEntitlements } from "@/lib/school-entitlements-guard";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccessWithEntitlements(
    request,
    slug,
    "core",
    undefined,
    true
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { access } = auth;
  if (!["director", "admin", "accountant"].includes(access.role)) {
    return NextResponse.json({ error: "permission_facturation_requise" }, { status: 403 });
  }

  const supabase = access.supabase;
  const { data: subscription, error: subscriptionError } = await supabase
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

  if (subscriptionError) {
    return NextResponse.json({ error: "abonnement_indisponible" }, { status: 500 });
  }

  const { data: entitlements, error: entitlementsError } = await supabase
    .from("school_entitlements")
    .select("*")
    .eq("school_id", access.school.id)
    .maybeSingle();

  if (entitlementsError) {
    return NextResponse.json({ error: "entitlements_indisponibles" }, { status: 500 });
  }

  const { data: invoices, error: invoicesError } = await supabase
    .from("saas_invoices")
    .select("id, invoice_number, amount_gnf, status, issue_date, due_date, paid_at")
    .eq("subscription_id", subscription?.id ?? "")
    .order("issue_date", { ascending: false })
    .limit(10);

  if (invoicesError) {
    return NextResponse.json({ error: "factures_indisponibles" }, { status: 500 });
  }

  const response = NextResponse.json({
    subscription: subscription ?? null,
    entitlements: entitlements ?? null,
    invoices: invoices ?? [],
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * Re-activation/plan changes require a server-verified payment (DEC-041).
 * The manual accounting validation workflow is not implemented yet; no
 * subscription row may be modified through this endpoint until it exists.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccessWithEntitlements(
    request,
    slug,
    "core",
    undefined,
    true
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (auth.access.role !== "director" && auth.access.role !== "admin") {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  return NextResponse.json(
    { error: "validation_paiement_requise" },
    { status: 409 }
  );
}

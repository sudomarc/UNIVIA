import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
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
 * POST /api/schools/[slug]/subscription — Créer/modifier abonnement (director, admin only)
 * Note: En production, l'upgrade/downgrade passe par paiement. Ici on simule pour démo.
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
  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:subscription:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const planCode = typeof body.plan_code === "string" ? body.plan_code : "";
  const billingCycle = typeof body.billing_cycle === "string" ? body.billing_cycle : "monthly";
  const billingEmail = optionalText(body.billing_email, 254);
  const billingName = optionalText(body.billing_name, 200);

  if (!planCode || !["starter", "professional", "enterprise"].includes(planCode)) {
    return NextResponse.json({ error: "plan_invalide" }, { status: 400 });
  }
  if (!["monthly", "yearly"].includes(billingCycle)) {
    return NextResponse.json({ error: "cycle_facturation_invalide" }, { status: 400 });
  }
  if (billingEmail !== null && billingEmail !== undefined && !isValidEmailAddress(billingEmail)) {
    return NextResponse.json({ error: "email_facturation_invalide" }, { status: 400 });
  }

  const supabase = access.supabase;

  // Récupérer plan ID
  const { data: plan, error: planError } = await supabase
    .from("plans")
    .select("id, price_monthly_gnf, price_yearly_gnf, max_users_per_school, max_students_per_school, max_storage_gb")
    .eq("code", planCode)
    .eq("is_active", true)
    .maybeSingle();
  if (planError) return NextResponse.json({ error: "plan_indisponible" }, { status: 500 });
  if (!plan) return NextResponse.json({ error: "plan_introuvable" }, { status: 404 });

  // Calculer dates période
  const now = new Date();
  const periodEnd = new Date(now);
  if (billingCycle === "yearly") {
    periodEnd.setFullYear(periodEnd.getFullYear() + 1);
  } else {
    periodEnd.setMonth(periodEnd.getMonth() + 1);
  }

  const amountGnf = billingCycle === "yearly" ? plan.price_yearly_gnf : plan.price_monthly_gnf;

  // Upsert abonnement
  const { data: subscription, error: subError } = await supabase.from("school_subscriptions").upsert({
    school_id: access.school.id,
    plan_id: plan.id,
    billing_cycle: billingCycle,
    status: "active",
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    billing_email: billingEmail,
    billing_name: billingName,
    // Tentative gratuite de 14 jours pour nouveau abonnement
    trial_end: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
  }, { onConflict: "school_id" }).select("*").single();

  if (subError) return NextResponse.json({ error: "creation_abonnement_impossible" }, { status: 500 });

  // Créer facture
  const invoiceNumber = `INV-${access.school.slug.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const { error: invoiceError } = await supabase.from("saas_invoices").insert({
    subscription_id: subscription.id,
    invoice_number: invoiceNumber,
    amount_gnf: amountGnf,
    status: "draft", // Sera marqué paid après paiement réel
    issue_date: now.toISOString(),
    due_date: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 jours
    line_items: [{
      description: `Abonnement ${planCode} (${billingCycle})`,
      quantity: 1,
      unit_price_gnf: amountGnf,
      total_gnf: amountGnf,
    }],
  });
  if (invoiceError) {
    // Non bloquant si facture échoue
    console.error("Erreur création facture:", invoiceError);
  }

  const response = NextResponse.json({ subscription, amount_gnf: amountGnf }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : undefined;
}

import { isValidEmailAddress } from "@/lib/validation";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isIsoDate } from "@/lib/dashboard";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:invoices:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const subscriptionId = typeof body.subscription_id === "string" ? body.subscription_id : "";
  const amountGnf = body.amount_gnf;
  const dueDate = typeof body.due_date === "string" ? body.due_date : "";
  const lineItems = Array.isArray(body.line_items) ? body.line_items : [];

  if (!UUID.test(subscriptionId) || typeof amountGnf !== "number" || !Number.isSafeInteger(amountGnf) || amountGnf <= 0 ||
      !isIsoDate(dueDate) || lineItems.length === 0) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;

  // Verify subscription belongs to this school
  const { data: subscription, error: subError } = await supabase
    .from("school_subscriptions")
    .select("id")
    .eq("id", subscriptionId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (subError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (!subscription) return NextResponse.json({ error: "abonnement_introuvable" }, { status: 404 });

  const now = new Date();
  const invoiceNumber = `INV-${access.school.slug.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const issueDate = now.toISOString();
  const dueDateTime = new Date(`${dueDate}T23:59:59.999Z`).toISOString();

  const totalLineItems = lineItems.reduce((sum: number, item: unknown) => {
    if (!item || typeof item !== "object") return sum;
    const i = item as Record<string, unknown>;
    const qty = typeof i.quantity === "number" ? i.quantity : 1;
    const price = typeof i.unit_price_gnf === "number" ? i.unit_price_gnf : 0;
    return sum + qty * price;
  }, 0);

  if (totalLineItems !== amountGnf) {
    return NextResponse.json({ error: "montant_lignes_incoherent" }, { status: 400 });
  }

  const { data: invoice, error } = await supabase.from("saas_invoices").insert({
    subscription_id: subscriptionId,
    invoice_number: invoiceNumber,
    amount_gnf: amountGnf,
    status: "draft",
    issue_date: issueDate,
    due_date: dueDateTime,
    line_items: lineItems,
  }).select("*").single();

  if (error) return NextResponse.json({ error: "creation_facture_impossible" }, { status: 500 });

  const response = NextResponse.json({ invoice }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
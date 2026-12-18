import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string; invoiceId: string }> };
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
  return { access: result.access };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, invoiceId } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  if (!UUID.test(invoiceId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:invoices:get" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = access.supabase;

  const { data: subscription } = await supabase
    .from("school_subscriptions")
    .select("id")
    .eq("school_id", access.school.id)
    .maybeSingle();

  if (!subscription) return NextResponse.json({ error: "abonnement_introuvable" }, { status: 404 });

  const { data: invoice, error } = await supabase
    .from("saas_invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("subscription_id", subscription.id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: "facture_indisponible" }, { status: 500 });
  if (!invoice) return NextResponse.json({ error: "facture_introuvable" }, { status: 404 });

  const response = NextResponse.json({ invoice });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * PATCH/DELETE fermés côté tenant (#212) : règlements, statuts et
 * annulations relèvent de la plateforme avec rapprochement tracé.
 * Un établissement ne se déclare jamais payé lui-même.
 */
export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  return NextResponse.json(
    { error: "reglement_facture_plateforme_requis" },
    { status: 403 }
  );
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  return NextResponse.json(
    { error: "annulation_facture_plateforme_requise" },
    { status: 403 }
  );
}

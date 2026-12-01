import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isIsoDate } from "@/lib/dashboard";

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

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, invoiceId } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  if (!["director", "admin", "accountant"].includes(access.role)) {
    return NextResponse.json({ error: "permission_comptabilite_requise" }, { status: 403 });
  }
  if (!UUID.test(invoiceId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:invoices:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const supabase = access.supabase;

  const { data: subscription } = await supabase
    .from("school_subscriptions")
    .select("id")
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (!subscription) return NextResponse.json({ error: "abonnement_introuvable" }, { status: 404 });

  const { data: invoice, error: invError } = await supabase
    .from("saas_invoices")
    .select("id, status, amount_gnf, paid_amount_gnf")
    .eq("id", invoiceId)
    .eq("subscription_id", subscription.id)
    .maybeSingle();
  if (invError) return NextResponse.json({ error: "facture_indisponible" }, { status: 500 });
  if (!invoice) return NextResponse.json({ error: "facture_introuvable" }, { status: 404 });

  // Status transition
  if (body.status !== undefined) {
    const newStatus = typeof body.status === "string" ? body.status : "";
    const validStatuses = ["draft", "sent", "paid", "overdue", "cancelled", "refunded"];
    if (!validStatuses.includes(newStatus)) {
      return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    }

    // Validate status transitions
    const currentStatus = invoice.status;
    const allowedTransitions: Record<string, string[]> = {
      draft: ["sent", "cancelled"],
      sent: ["paid", "overdue", "cancelled"],
      overdue: ["paid", "cancelled"],
      paid: ["refunded"],
      cancelled: [],
      refunded: [],
    };
    if (!allowedTransitions[currentStatus]?.includes(newStatus)) {
      return NextResponse.json({ error: "transition_statut_impossible" }, { status: 400 });
    }

    const updates: Record<string, unknown> = { status: newStatus, updated_at: new Date().toISOString() };

    if (newStatus === "paid") {
      const paidAt = typeof body.paid_at === "string" ? body.paid_at : new Date().toISOString();
      if (!isIsoDate(paidAt)) return NextResponse.json({ error: "date_paiement_invalide" }, { status: 400 });

      const paidAmount = typeof body.paid_amount_gnf === "number" ? body.paid_amount_gnf : invoice.amount_gnf;
      if (typeof paidAmount !== "number" || !Number.isSafeInteger(paidAmount) || paidAmount < 0 || paidAmount > invoice.amount_gnf) {
        return NextResponse.json({ error: "montant_paiement_invalide" }, { status: 400 });
      }

      const paymentMethod = typeof body.payment_method === "string" ? body.payment_method : null;
      const paymentReference = typeof body.payment_reference === "string" ? body.payment_reference : null;

      updates.paid_at = paidAt;
      updates.paid_amount_gnf = paidAmount;
      if (paymentMethod) updates.payment_method = paymentMethod;
      if (paymentReference) updates.payment_reference = paymentReference;
    }

    if (newStatus === "sent") {
      const sentAt = typeof body.sent_at === "string" ? body.sent_at : new Date().toISOString();
      if (!isIsoDate(sentAt)) return NextResponse.json({ error: "date_envoi_invalide" }, { status: 400 });
      updates.issue_date = sentAt;
    }

    if (Object.keys(updates).length > 0) {
      const { data, error } = await supabase
        .from("saas_invoices")
        .update(updates)
        .eq("id", invoiceId)
        .eq("subscription_id", subscription.id)
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: "mise_a_jour_facture_impossible" }, { status: 500 });

      const response = NextResponse.json({ invoice: data });
      if (access.session) setSessionCookies(response, access.session);
      return response;
    }
  }

  // Other updatable fields for draft invoices
  if (invoice.status === "draft") {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.due_date !== undefined) {
      if (typeof body.due_date !== "string" || !isIsoDate(body.due_date)) {
        return NextResponse.json({ error: "echeance_invalide" }, { status: 400 });
      }
      updates.due_date = new Date(`${body.due_date}T23:59:59.999Z`).toISOString();
    }
    if (body.line_items !== undefined) {
      const lineItems = Array.isArray(body.line_items) ? body.line_items : [];
      if (lineItems.length === 0) return NextResponse.json({ error: "lignes_requises" }, { status: 400 });
      const total = lineItems.reduce((sum: number, item: unknown) => {
        if (!item || typeof item !== "object") return sum;
        const i = item as Record<string, unknown>;
        const qty = typeof i.quantity === "number" ? i.quantity : 1;
        const price = typeof i.unit_price_gnf === "number" ? i.unit_price_gnf : 0;
        return sum + qty * price;
      }, 0);
      if (total !== invoice.amount_gnf) {
        return NextResponse.json({ error: "montant_lignes_incoherent" }, { status: 400 });
      }
      updates.line_items = lineItems;
    }
    if (Object.keys(updates).length > 1) { // more than just updated_at
      const { data, error } = await supabase
        .from("saas_invoices")
        .update(updates)
        .eq("id", invoiceId)
        .eq("subscription_id", subscription.id)
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: "mise_a_jour_facture_impossible" }, { status: 500 });

      const response = NextResponse.json({ invoice: data });
      if (access.session) setSessionCookies(response, access.session);
      return response;
    }
  }

  return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, invoiceId } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }
  if (!UUID.test(invoiceId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:invoices:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = access.supabase;

  const { data: subscription } = await supabase
    .from("school_subscriptions")
    .select("id")
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (!subscription) return NextResponse.json({ error: "abonnement_introuvable" }, { status: 404 });

  const { data: invoice, error: invError } = await supabase
    .from("saas_invoices")
    .select("status")
    .eq("id", invoiceId)
    .eq("subscription_id", subscription.id)
    .maybeSingle();
  if (invError) return NextResponse.json({ error: "facture_indisponible" }, { status: 500 });
  if (!invoice) return NextResponse.json({ error: "facture_introuvable" }, { status: 404 });

  // Only allow deletion of draft or cancelled invoices
  if (!["draft", "cancelled"].includes(invoice.status)) {
    return NextResponse.json({ error: "suppression_impossible_statut" }, { status: 400 });
  }

  const { error } = await supabase
    .from("saas_invoices")
    .delete()
    .eq("id", invoiceId)
    .eq("subscription_id", subscription.id);

  if (error) return NextResponse.json({ error: "suppression_facture_impossible" }, { status: 500 });

  const response = NextResponse.json({ deleted: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
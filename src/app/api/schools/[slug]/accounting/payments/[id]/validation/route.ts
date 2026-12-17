import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  canDecidePayment,
  parsePaymentDecision,
  statusAfterDecision,
  type PaymentValidationStatus,
} from "@/lib/payment-validation";

/**
 * PATCH /api/schools/[slug]/accounting/payments/[id]/validation (#302)
 * Corps : { action: "validate" | "reject", reason?: string }
 *
 * Seule la comptabilité (`finance_write`, rôle accountant) peut valider ou
 * rejeter. La décision est atomique : l'UPDATE ne touche que les lignes
 * encore `pending`/`legacy` du tenant, donc une double validation ou une
 * décision concurrente échoue en 409 au lieu d'écraser la première.
 * Acteur, date et motif sont horodatés/attribués ; le trigger base
 * `payments_guard_validation_transition` refuse toute autre transition et
 * écrit l'audit.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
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
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:payment-validation",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const decision = parsePaymentDecision(payload as { action?: unknown; reason?: unknown });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error }, { status: 400 });
  }

  const { data: existing, error: readError } = await access.supabase
    .from("payments")
    .select("id,validation_status")
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "paiement_introuvable" }, { status: 404 });
  if (!canDecidePayment(existing.validation_status as PaymentValidationStatus)) {
    return NextResponse.json({ error: "paiement_deja_decide" }, { status: 409 });
  }

  const nextStatus = statusAfterDecision(decision.action);
  const { data, error } = await access.supabase
    .from("payments")
    .update({
      validation_status: nextStatus,
      validated_by: access.userId,
      validated_at: new Date().toISOString(),
      rejection_reason: decision.reason,
    })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .in("validation_status", ["pending", "legacy"])
    .select("id,student_id,fee_id,montant_gnf,recu_le,validation_status,validated_by,validated_at,rejection_reason")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "decision_impossible" }, { status: 500 });
  if (!data) {
    // Décision concurrente entre la lecture et l'écriture.
    return NextResponse.json({ error: "paiement_deja_decide" }, { status: 409 });
  }

  // #303 : un trop-perçu sur paiement validé devient un crédit étudiant
  // (idempotent par paiement, jamais de remboursement espèces standard).
  let creditCreatedGnf = 0;
  if (decision.action === "validate") {
    const { data: credit, error: creditError } = await access.supabase.rpc(
      "create_student_credit_from_payment",
      { p_payment_id: id }
    );
    if (!creditError && typeof credit === "number") creditCreatedGnf = credit;
  }

  const response = NextResponse.json({ payment: data, credit_created_gnf: creditCreatedGnf });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

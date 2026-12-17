import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isReceiptEligible, type PaymentValidationStatus } from "@/lib/payment-validation";
import { buildReceiptPdf } from "@/lib/payment-receipt";

/**
 * GET /api/schools/[slug]/accounting/payments/[id]/receipt (#302)
 *
 * Émet le reçu PDF d'un paiement VALIDÉ uniquement (pending/rejected/legacy
 * -> 409). Chaque émission est inscrite au registre `payment_receipts`
 * (référence unique, empreinte SHA-256 du PDF, version) ; une réémission
 * crée une nouvelle version historisée, jamais un écrasement silencieux.
 * Le trigger base refuse aussi tout reçu pour un paiement non validé.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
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
    keyPrefix: "tenant:accounting:payment-receipt",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data: payment, error: readError } = await access.supabase
    .from("payments")
    .select("id,montant_gnf,recu_le,validation_status,validated_at,provider_reference,payment_methods(name,type)")
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!payment) return NextResponse.json({ error: "paiement_introuvable" }, { status: 404 });
  if (!isReceiptEligible(payment.validation_status as PaymentValidationStatus)) {
    return NextResponse.json({ error: "recu_apres_validation_uniquement" }, { status: 409 });
  }

  const { data: previous, error: previousError } = await access.supabase
    .from("payment_receipts")
    .select("id,version")
    .eq("payment_id", id)
    .eq("school_id", access.school.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (previousError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const version = (previous?.version ?? 0) + 1;
  const reference = `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const pdf = buildReceiptPdf({
    reference,
    schoolName: access.school.name,
    amountGnf: payment.montant_gnf as number,
    receivedOn: payment.recu_le as string,
    validatedAt: payment.validated_at as string,
    version,
    paymentMethod:
      (payment.payment_methods as { name?: string } | null)?.name ?? null,
    providerReference: (payment.provider_reference as string | null) ?? null,
  });
  const contentHash = createHash("sha256").update(pdf).digest("hex");

  const { error: insertError } = await access.supabase.from("payment_receipts").insert({
    school_id: access.school.id,
    payment_id: id,
    reference,
    content_hash: contentHash,
    version,
    supersedes_id: previous?.id ?? null,
    issued_by: access.userId,
  });
  if (insertError) {
    return NextResponse.json({ error: "emission_recu_impossible" }, { status: 500 });
  }

  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${reference}.pdf"`,
      "x-receipt-reference": reference,
      "x-receipt-version": String(version),
      "cache-control": "private, no-store",
    },
  });
}

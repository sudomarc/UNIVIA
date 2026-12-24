import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { confirmSandboxWebhookFromServer } from "@/lib/orange-money-server";

/**
 * POST /api/webhooks/orange-money-sandbox (#587) — confirmation sandbox
 * signée HMAC-SHA256 horodatée (en-tête `x-univia-signature`,
 * format `t=<secondes>,v1=<hex>`), anti-rejeu par event_id,
 * idempotence par transaction_id. Aucun paiement réel : sandbox
 * désactivé par défaut, mode live toujours refusé (fail closed).
 * Corps attendu : { id, school_id, data: { transaction_id, amount_gnf } }.
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "webhook:orange-money-sandbox",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const signatureHeader = request.headers.get("x-univia-signature") ?? "";
  const body = await request.text();
  if (body.length === 0 || body.length > 16_384) {
    return NextResponse.json({ error: "corps_webhook_invalide" }, { status: 400 });
  }
  try {
    const result = await confirmSandboxWebhookFromServer({
      signatureHeader,
      body,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    if (!result.ok) {
      const status =
        result.error === "sandbox_non_configure" ||
        result.error === "paiement_reel_non_autorise"
          ? 503
          : result.error === "signature_invalide_ou_expiree"
            ? 401
            : 400;
      return NextResponse.json({ error: result.error }, { status });
    }
    if (result.status === "matched") {
      return NextResponse.json({
        mode: "sandbox",
        real_money: false,
        status: "matched",
        transaction_id: result.transaction.transaction_id,
        receipt_reference: result.receipt.reference,
        balance_gnf: result.balance_gnf,
      });
    }
    return NextResponse.json(
      {
        mode: "sandbox",
        real_money: false,
        status: "exception",
        code: result.code,
        transaction_id: result.transaction?.transaction_id ?? null,
        remaining_gnf: result.remaining_gnf,
      },
      // Référence inconnue : event_id non consommé, l'émetteur peut
      // réessayer après enregistrement local de la transaction.
      { status: result.code === "reference_inconnue" ? 404 : 200 }
    );
  } catch (error) {
    const missing =
      error instanceof Error && error.message === "fonctionnalite_non_deployee";
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "sandbox_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { verifyLicenceOnline } from "@/lib/revocation-distribution";

/**
 * POST /api/license/verify — double vérification en ligne de la licence
 * auprès du registre Carbone, appelée par /setup avant l'activation.
 * Licence révoquée, inconnue du registre ou registre injoignable :
 * refus explicite, aucune activation.
 */
export async function POST(request: NextRequest) {
  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "license:verify" });
  if (!rateLimit.allowed) return NextResponse.json({ ok: false, error: "trop_de_requetes" }, { status: 429 });
  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ ok: false, error: "corps_invalide" }, { status: 400 });
  }
  const token = (payload as { license_token?: unknown } | null)?.license_token;
  if (typeof token !== "string" || !token.trim() || token.length > 8192) {
    return NextResponse.json({ ok: false, error: "champs_invalides" }, { status: 400 });
  }
  const check = await verifyLicenceOnline(token.trim());
  if (!check.ok) {
    const status = check.error === "unreachable" ? 503 : 403;
    return NextResponse.json({ ok: false, error: check.error }, { status });
  }
  return NextResponse.json({ ok: true, state: check.state });
}
